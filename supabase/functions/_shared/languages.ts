export const indicLanguages = new Set([
  'as',
  'bn',
  'brx',
  'doi',
  'gu',
  'hi',
  'kn',
  'ks',
  'kok',
  'mai',
  'ml',
  'mni',
  'mr',
  'ne',
  'or',
  'od',
  'pa',
  'sa',
  'sat',
  'sd',
  'ta',
  'te',
  'ur',
]);

// English names for every language the client offers. Gemini prompts need
// names, not ISO codes — "Translate into kok" reads as noise to the model.
const languageNames: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  bn: 'Bengali',
  ta: 'Tamil',
  te: 'Telugu',
  mr: 'Marathi',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  pa: 'Punjabi',
  od: 'Odia',
  or: 'Odia',
  as: 'Assamese',
  ur: 'Urdu',
  ne: 'Nepali',
  sa: 'Sanskrit',
  kok: 'Konkani',
  mai: 'Maithili',
  mni: 'Manipuri (Meitei)',
  sd: 'Sindhi',
  ks: 'Kashmiri',
  doi: 'Dogri',
  brx: 'Bodo',
  sat: 'Santali',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  zh: 'Mandarin Chinese',
  ar: 'Arabic',
  ja: 'Japanese',
  pt: 'Portuguese',
  ru: 'Russian',
};

export function normalizeLanguage(value?: string | null): string {
  if (!value?.trim()) return 'auto';
  const lower = value.trim().toLowerCase();
  if (lower === 'unknown') return 'auto';
  return lower.split('-')[0] || 'auto';
}

export function isIndicLanguage(value?: string | null): boolean {
  return indicLanguages.has(normalizeLanguage(value));
}

export function languageName(code: string): string {
  const normalized = normalizeLanguage(code);
  if (normalized === 'auto') return 'auto';
  return languageNames[normalized] ?? code;
}
