import { version } from '../../manifest.json';
import { revision as whisper, seconds } from '../../scripts/whisper-assets.json';
import { ENGINES, type EngineInfo } from './engines.js';

export const EXTENSION_VERSION = version;
/** The text engine this build carries. */
export const ENGINE: EngineInfo = ENGINES[__DOOMSCROLL_ENGINE__];
export const MODEL_REVISION = ENGINE.revision;
export const SPEECH_REVISION = whisper;
/** Seconds of sound the speech model is given. A sample is shorter, and silence fills the rest. */
export const SPEECH_SECONDS = seconds;
export const BUILD = version + (__DOOMSCROLL_MODEL__ ? '/model' : '/rules') + '/capture-2/' + __DOOMSCROLL_SOURCE__;
export const REFRESH =
  'Doomscroll paused. Refresh this Instagram tab to load the current extension.';
export function compatible(build: unknown) {
  return build === BUILD && (chrome.runtime.getManifest?.().version ?? version) === version;
}
