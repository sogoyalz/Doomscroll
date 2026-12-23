import { sourceOutcomes } from '@shared/provenance.js';
import { candidates } from '@shared/evidence.js';
import { explainAnalysis, type ReelAnalysis } from '@shared/analysis.js';
import type { ClassificationResult, NewReelEvent } from '@shared/types.js';

let active: chrome.runtime.Port | undefined;
let started = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
export function stopDiagnostic() {
  clearTimeout(timer);
  const old = active;
  active = undefined;
  old?.disconnect();
}
export function listenForDiagnostic() {
  chrome.runtime.onConnect?.addListener((port) => {
    if (
      port.name !== 'inspect-reels' ||
      port.sender?.id !== chrome.runtime.id ||
      port.sender.url !== chrome.runtime.getURL('src/options/index.html')
    )
      return;
    stopDiagnostic();
    active = port;
    started = Date.now();
    timer = setTimeout(stopDiagnostic, 300000);
    port.onDisconnect.addListener(() => {
      if (active === port) active = undefined;
    });
  });
}
export function diagnosticTarget(start: number) {
  return start >= started && Date.now() - started < 300000 ? active : undefined;
}

export function showDiagnostic(
  target: chrome.runtime.Port,
  page: NewReelEvent,
  fused: NewReelEvent,
  analysis: ReelAnalysis,
  result: ClassificationResult | null,
  ocr: string,
  speech: string,
  elapsed: number,
  reason: string,
  model?: ClassificationResult | null,
  normalized = '',
) {
  if (target !== diagnosticTarget(page.startedAt)) return;
  try {
    const isolated = (screenText: string) =>
      candidates({ screenText, captionText: null, hashtags: [], audioName: null });
    const report = page.mediaReport;
    target.postMessage({
      observationId: page.id,
      contentBuild: page.contentBuild,
      workerBuild: page.audit?.worker,
      classifier: analysis.classifierVersion,
      taxonomy: analysis.taxonomyVersion,
      revision: page.audit?.revision,
      state: page.audit?.state,
      'Source outcomes': sourceOutcomes({ ...page, classificationDetails: result?.details }),
      'Queue ms': page.audit?.queueMs,
      'Normalized semantic input': normalized,
      'Top candidates': model?.candidates,
      'Decision status': analysis.status,
      reelShortcode: page.reelShortcode,
      startedAt: new Date(page.startedAt).toISOString(),
      endedAt: new Date(page.endedAt).toISOString(),
      'Caption completeness': page.captionCompleteness,
      'OCR status': report?.ocr ?? 'off',
      'Speech status': report?.speech ?? 'off',
      'Speech task': report?.speechTask,
      'Hindi hint': report?.hindiHint,
      'Romanized Hindi cues': analysis.inputs.hinglish,
      'View ended': new Date(page.endedAt).toLocaleTimeString(),
      Caption: page.captionText || 'Missing',
      Hashtags: page.hashtags.join(' '),
      'Page text': page.screenText,
      'Audio title': page.audioName,
      'Page rule points': candidates(page),
      OCR: ocr,
      'OCR rule points': isolated(ocr),
      Speech: speech,
      'Speech rule points': isolated(speech),
      'Detected language': report?.detectedLanguage,
      'Decoder mode': report?.language,
      'Added sources': report?.sources?.join(', ') || 'None',
      'Combined rule points': candidates({
        ...fused,
        audioName: model || report?.sources?.length ? null : page.audioName,
      }),
      'Model candidates passing thresholds': model?.details,
      'Selection rule': reason,
      'Model state': page.audit?.semantic ?? report?.semantic ?? result?.details?.status,
      'Final category': result?.category,
      'Heuristic score': result?.confidence,
      Topic: analysis.topic,
      Tone: analysis.tone,
      Decision: explainAnalysis(analysis),
      'Processing ms': elapsed,
    });
  } catch {
    /* A closed inspector must never affect recording. */
  }
}
