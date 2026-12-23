import type { MediaSample } from '@shared/media.js';
import { isBetterFrame, textScore } from './frame-text.js';

const RATE = 16000;
const LIMIT = RATE * 5;
/** Looks at the picture three times and keeps the one frame most likely to have words on it. */
export const FRAME_TIMES_MS = [450, 1800, 3600];

// Tap this player only. No microphone, tab capture, playback or volume changes.
export function samplePlayer(video: HTMLVideoElement, eligible: () => boolean) {
  const source = video.currentSrc;
  const samples = new Int16Array(LIMIT);
  let count = 0;
  let energy = 0;
  let frame: string | undefined;
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let processor: ScriptProcessorNode | undefined;
  const valid = () => eligible() && video.isConnected && video.currentSrc === source;
  let kept: number | null = null;
  const timers = FRAME_TIMES_MS.map((ms) => setTimeout(takeFrame, ms));
  function takeFrame() {
    if (!valid() || video.readyState < 2 || !video.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 960 / video.videoHeight, 720 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const score = textScore(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (!isBetterFrame(score, kept)) return;
      const url = canvas.toDataURL('image/jpeg', 0.87);
      if (url.length > 400000) return;
      frame = url;
      kept = score;
    } catch {
      /* Protected or cross-origin video. Leave it unread. */
    }
  }
  function stopAudio() {
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
    }
    stream?.getTracks().forEach((t) => t.stop());
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
    context = undefined;
  }
  const deadline = setTimeout(stopAudio, 5500);
  try {
    // For a stream-backed player, captureStream can return the source tracks.
    // Only stop our own clones, never the player's live tracks.
    stream =
      video.srcObject instanceof MediaStream
        ? video.srcObject.clone()
        : (video as HTMLVideoElement & { captureStream(): MediaStream }).captureStream();
    stream.getVideoTracks().forEach((t) => t.stop());
    if (stream.getAudioTracks().length) {
      context = new AudioContext({ sampleRate: RATE });
      const input = context.createMediaStreamSource(stream);
      // Silent output buffer. Never route the captured input to speakers.
      processor = context.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (e) => {
        if (!valid()) return stopAudio();
        if (video.paused || video.seeking) return;
        const data = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < data.length && count < LIMIT; i++) {
          const v = Math.max(-1, Math.min(1, data[i]!));
          samples[count++] = Math.round(v * 32767);
          energy += v * v;
        }
        if (count >= LIMIT) stopAudio();
      };
      input.connect(processor);
      processor.connect(context.destination);
      void context.resume().catch(stopAudio);
    }
  } catch {
    stopAudio();
  }
  return (discard = false): MediaSample | undefined => {
    timers.forEach(clearTimeout);
    clearTimeout(deadline);
    stopAudio();
    if (discard) return;
    if (count < RATE * 2) return { frame, audio: count ? 'short' : 'unavailable' };
    if (energy / count < 0.00001) return { frame, audio: 'silent' };
    const bytes = new Uint8Array(samples.buffer, 0, count * 2);
    let raw = '';
    for (let i = 0; i < bytes.length; i += 8192)
      raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { frame, pcm: btoa(raw), audio: 'sampled' };
  };
}
