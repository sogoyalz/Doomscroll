import { version } from '../../manifest.json';
import { revision } from '../../scripts/model-assets.json';
import { revision as whisper } from '../../scripts/whisper-assets.json';

export const EXTENSION_VERSION = version;
export const MODEL_REVISION = revision;
export const SPEECH_REVISION = whisper;
export const BUILD = version + (__DOOMSCROLL_MODEL__ ? '/model' : '/rules') + '/capture-2/' + __DOOMSCROLL_SOURCE__;
export const REFRESH =
  'Doomscroll paused. Refresh this Instagram tab to load the current extension.';
export function compatible(build: unknown) {
  return build === BUILD && (chrome.runtime.getManifest?.().version ?? version) === version;
}
