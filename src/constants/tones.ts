export type PresetToneId = 'default' | 'formal' | 'casual' | 'very_casual';
export type ToneId = PresetToneId | 'custom';

export type CustomTone = {id: string; name: string; instruction: string};
export type ToneConfiguration = {
  mode: ToneId;
  customToneId: string | null;
  customTones: CustomTone[];
};

export const CUSTOM_TONE_MAX_LENGTH = 400;
export const CUSTOM_TONE_NAME_MAX_LENGTH = 80;
const LEGACY_CUSTOM_TONE_ID = '00000000-0000-4000-8000-000000000001';

export const TONES: ReadonlyArray<{
  id: PresetToneId;
  label: string;
  description: string;
  example: string;
}> = [
  {
    id: 'default',
    label: 'Default',
    description:
      'Cleaned-up text with natural punctuation, close to what you actually said.',
    example: 'I finished the report. It’s ready for review.',
  },
  {
    id: 'formal',
    label: 'Formal',
    description:
      'Professional tone with complete sentences and proper grammar.',
    example: 'I have finished the report. It is ready for review.',
  },
  {
    id: 'casual',
    label: 'Casual',
    description:
      'Relaxed tone with light punctuation that keeps your natural phrasing.',
    example: 'I finished the report, it’s ready for review.',
  },
  {
    id: 'very_casual',
    label: 'Very casual',
    description:
      'Lowercase with minimal punctuation, like a quick chat message.',
    example: 'i finished the report its ready for review',
  },
];

export function isPresetToneId(value: unknown): value is PresetToneId {
  return TONES.some(tone => tone.id === value);
}

const isToneId = (value: unknown): value is ToneId =>
  value === 'custom' || isPresetToneId(value);

export function parseToneConfiguration(
  value: unknown,
): ToneConfiguration | null {
  if (!value || typeof value !== 'object') return null;
  const {mode, customToneId, customTones} = value as Partial<ToneConfiguration>;
  if (!isToneId(mode) || !Array.isArray(customTones)) return null;
  if (
    !customTones.every(
      tone =>
        tone &&
        typeof tone.id === 'string' &&
        typeof tone.name === 'string' &&
        typeof tone.instruction === 'string',
    )
  )
    return null;
  if (
    customToneId !== null &&
    !customTones.some(tone => tone.id === customToneId)
  ) {
    return null;
  }
  return {
    mode,
    customToneId: customToneId ?? null,
    customTones: customTones.map(({id, name, instruction}) => ({
      id,
      name,
      instruction,
    })),
  };
}

export function readToneConfiguration(
  preferences?: {
    tone_configuration?: unknown;
    tone?: string | null;
    custom_tone?: string | null;
  } | null,
): ToneConfiguration {
  const configuration = parseToneConfiguration(preferences?.tone_configuration);
  if (configuration) return configuration;

  const instruction = preferences?.custom_tone
    ?.trim()
    .slice(0, CUSTOM_TONE_MAX_LENGTH);
  const customTones = instruction
    ? [{id: LEGACY_CUSTOM_TONE_ID, name: 'Custom', instruction}]
    : [];
  const mode = preferences?.tone;
  return {
    mode: isToneId(mode) ? mode : 'default',
    customToneId: customTones[0]?.id ?? null,
    customTones,
  };
}

export function selectedToneId(configuration: ToneConfiguration): string {
  return configuration.mode === 'custom'
    ? configuration.customToneId ?? 'default'
    : configuration.mode;
}

export function dictationTone(configuration: ToneConfiguration): {
  tone: ToneId;
  toneInstruction: string;
} {
  if (configuration.mode !== 'custom') {
    return {tone: configuration.mode, toneInstruction: ''};
  }
  const activeTone = configuration.customTones.find(
    tone => tone.id === configuration.customToneId,
  );
  return activeTone
    ? {tone: 'custom', toneInstruction: activeTone.instruction}
    : {tone: 'default', toneInstruction: ''};
}
