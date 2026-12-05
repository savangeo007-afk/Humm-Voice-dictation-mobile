export type OnboardingData = {
  name: string;
  age: string;
  languages: string[];
};

export type DictationSource =
  | 'floating_icon'
  | 'keyboard_toolbar'
  | 'windows_hotkey';

export type EngineUsed =
  | 'local'
  | 'sarvam'
  | 'deepgram'
  | 'soniox'
  | 'whispr'
  | 'openai';

export type InsertionStatus = 'inserted' | 'clipboard_only' | 'failed';

export type TranscriptionHistoryItem = {
  id: string;
  text: string;
  rawText?: string;
  feature?: 'transcription' | 'translation';
  timestamp: number;
  wordCount: number;
  duration?: number; // seconds, used for WPM calculation
  language: string;
  status: 'success' | 'pending' | 'failed';
  appName?: string;
  platform?: 'android' | 'windows' | 'web' | 'ios' | 'mac';
  recovered?: boolean;
  source?: DictationSource;
  engineUsed?: EngineUsed;
  formatted: boolean;
  insertionStatus: InsertionStatus;
  retryCount: number;
  errorCode?: string;
  revisions?: Record<string, number>;
};

export type DictionaryEntry = {
  id: string;
  wrong: string;
  correct: string;
  revisions?: Record<string, number>;
};

export type PersonalContext = {
  id: string;
  trigger: string;
  snippet: string;
  revisions?: Record<string, number>;
};

export type UserPlan = 'free' | 'premium';

export type ReferralSource =
  | 'twitter'
  | 'linkedin'
  | 'youtube'
  | 'instagram'
  | 'friend_family'
  | 'other';

export type Announcement = {
  id: string;
  title: string;
  body: string;
};

export type UserProfile = {
  id?: string;
  name: string;
  age: string;
  dateOfBirth?: string | null;
  languages: string[];
  plan: UserPlan;
  email?: string;
  avatarPath?: string | null;
  jobTitle?: string | null;
  company?: string | null;
  country?: string | null;
  referralSource?: ReferralSource | null;
  referralOther?: string | null;
  onboardingCompletedAt?: string | null;
};

export type UserSettings = {
  privacyMode: boolean;
  soundEnabled: boolean;
  hapticEnabled: boolean;
};

export type AppStats = {
  totalWords: number;
  appsUsed: number;
  wpm: number;
  languagesSpoken: string[];
};
