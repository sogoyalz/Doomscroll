// Only the live message carries media. Never put this object in a pending view.
export interface MediaSample {
  frame?: string;
  pcm?: string;
  audio: 'unavailable' | 'short' | 'silent' | 'sampled';
}

export type Recognition =
  | 'unavailable'
  | 'short'
  | 'silent'
  | 'empty'
  | 'read'
  /** Speech was heard, in a language this build does not use as evidence. */
  | 'unsupported-language'
  | 'timeout'
  | 'failed';
export interface MediaReport {
  ocr: Recognition;
  speech: Recognition;
  detectedLanguage?: string;
  /** `translate` and `hi` appear only on records from builds that decoded Hindi. */
  speechTask?: 'transcribe' | 'translate';
  language?: 'hi' | 'en' | 'other';
  sources?: string[];
  semantic?: 'ran' | 'fallback' | 'timeout' | 'no-text';
}

export function validSample(value: unknown): value is MediaSample {
  if (!value || typeof value !== 'object') return false;
  const { frame, pcm, audio } = value as MediaSample;
  return (
    ['unavailable', 'short', 'silent', 'sampled'].includes(audio) &&
    (frame === undefined ||
      (typeof frame === 'string' &&
        frame.length <= 400000 &&
        /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(frame))) &&
    (audio === 'sampled'
      ? typeof pcm === 'string' &&
        pcm.length <= 220000 &&
        pcm.length >= 85336 &&
        /^[a-zA-Z0-9+/]+={0,2}$/.test(pcm)
      : pcm === undefined)
  );
}
