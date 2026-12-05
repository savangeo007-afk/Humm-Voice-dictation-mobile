export type SonioxTranscriptSnapshot = {
  confirmed: string;
  draft: string;
  translatedConfirmed: string;
  translatedDraft: string;
  sourceLanguage: string;
  translatedTrack: boolean;
};

export function refreshSonioxTranscriptSnapshot<T extends SonioxTranscriptSnapshot>(
  state: T,
  snapshot: SonioxTranscriptSnapshot,
): T {
  return {...state, ...snapshot};
}

/** With only audio frames and ping controls, Soniox request N maps to PCM frame N. */
export function shouldForwardSonioxFrame(frameIndex: number, lastRequest: number): boolean {
  return frameIndex >= lastRequest;
}

/** lastRequest may include the empty end frame after every PCM frame. */
export function shouldSendSonioxEnd(audioFrameCount: number, lastRequest: number): boolean {
  return lastRequest <= audioFrameCount;
}
