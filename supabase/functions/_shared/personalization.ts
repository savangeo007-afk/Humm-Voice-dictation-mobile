export type DictionaryEntry = {wrong?: string; correct?: string};
export type PersonalContext = {trigger?: string; snippet?: string};

export type SonioxContext = {
  general?: Array<{key: string; value: string}>;
  text?: string;
  terms?: string[];
};

/**
 * Phrase hints for the recognisers. We bias toward the *corrected* spelling and
 * the context triggers, so the model hears the term right instead of relying on
 * applyDictionaryAndContexts to repair a mangled transcript afterwards.
 * Screen text (window title + focused-field content) contributes proper-noun-ish
 * words, appended AFTER dictionary terms so the user's own words win the
 * downstream keyterm cap.
 */
export function keytermsFrom(
  dictionary: DictionaryEntry[] = [],
  contexts: PersonalContext[] = [],
  screenText?: string,
): string[] {
  const terms = [
    ...dictionary.map(entry => entry.correct),
    ...contexts.map(context => context.trigger),
    ...screenTerms(screenText),
  ];
  return [...new Set(terms.map(term => term?.trim()).filter((term): term is string => !!term))];
}

/** Build Soniox's documented structured context from app and user context. */
export function sonioxContextFrom(input: {
  dictionary?: DictionaryEntry[];
  contexts?: PersonalContext[];
  appName?: string;
  windowTitle?: string;
  fieldText?: string;
}): SonioxContext | undefined {
  const screenText = [input.windowTitle, input.fieldText].filter(Boolean).join(' ');
  const terms = keytermsFrom(input.dictionary, input.contexts, screenText);
  const general = [
    input.appName && {key: 'application', value: input.appName},
    input.windowTitle && {key: 'window', value: input.windowTitle},
    {key: 'task', value: 'single-speaker dictated text; return a clean transcription only'},
  ].filter((item): item is {key: string; value: string} => !!item);
  const text = input.fieldText?.trim().slice(0, 6_000);
  if (!terms.length && !general.length && !text) return undefined;
  return {
    general,
    ...(text ? {text: `Text already present in the focused field; use it only as context and do not repeat it verbatim:\n${text}`} : {}),
    ...(terms.length ? {terms: terms.slice(0, 200)} : {}),
  };
}

const SCREEN_TERM_LIMIT = 40;

/** Capitalised/distinct words only — recognisers take a phrase list, not prose. */
function screenTerms(text: string | undefined): string[] {
  if (!text) return [];
  const words = text.match(/\b[A-Z][a-zA-Z0-9'-]{2,}\b/g) ?? [];
  return [...new Set(words)].slice(0, SCREEN_TERM_LIMIT);
}

/**
 * Word-boundary matching that works outside ASCII.
 *
 * `\b` is defined against `\w` (`[A-Za-z0-9_]`), so every character of an Indic —
 * or Cyrillic, Greek, CJK… — term is a NON-word character to it. `\bനമസ്കാരം\b`
 * therefore asserts a boundary between two non-word characters, which can never
 * hold, and the entry silently never applies. Same failure at the edges of terms
 * like `C++` or `@work`.
 *
 * Unicode lookarounds fix both: assert "not preceded/followed by another letter,
 * digit or underscore", and only where the term's own edge is such a character
 * (so `C++` still matches before a space or end of line).
 */
const LETTERLIKE = /[\p{L}\p{N}_]/u;

function boundedPattern(term: string): string {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefix = LETTERLIKE.test(term[0]) ? '(?<![\\p{L}\\p{N}_])' : '';
  const suffix = LETTERLIKE.test(term[term.length - 1]) ? '(?![\\p{L}\\p{N}_])' : '';
  return `${prefix}${escaped}${suffix}`;
}

/**
 * The single place substitutions happen. The client used to run this a second
 * time over the response, which double-expanded every entry — a snippet
 * containing its own trigger grew on each pass. Keep it server-side and once.
 */
export function applyDictionaryAndContexts(
  text: string,
  dictionary: DictionaryEntry[] = [],
  contexts: PersonalContext[] = [],
): string {
  let result = text;

  for (const entry of dictionary) {
    if (!entry.wrong?.trim() || entry.correct === undefined) continue;
    const correct = entry.correct;
    // Function replacement, not a string: a replacement containing `$&`, `$1` or
    // `$'` (all legal things for a user to want typed out) would otherwise be
    // expanded as a pattern reference instead of inserted verbatim.
    result = result.replace(new RegExp(boundedPattern(entry.wrong.trim()), 'giu'), () => correct);
  }

  for (const context of contexts) {
    if (!context.trigger?.trim() || context.snippet === undefined) continue;
    const snippet = context.snippet;
    result = result.replace(new RegExp(boundedPattern(context.trigger.trim()), 'giu'), () => snippet);
  }

  return result;
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/u).filter(Boolean).length;
}
