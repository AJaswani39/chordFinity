import type { LiveChordDiagnostics } from './liveChord';
export type CandidateDecision = {
  midi: number;
  frequency: number;
  confidence: number;
  threshold: number;
  harmonicSupport: number | null;
  periodicity: number | null;
  coverage: number;
  accepted: boolean;
  reason: string;
};

// Detector-owned mutable telemetry. UI consumers copy only at their display cadence.
export type DetectionDiagnostics = {
  rmsDb: number;
  floorDb: number;
  snrDb: number;
  flatness: number | null;
  clipping: number;
  activationDb: number;
  releaseDb: number;
  calibration: 'collecting' | 'ready' | 'waiting for quiet';
  calibrationMs: number;
  gateReason: string;
  peaks: number;
  candidates: CandidateDecision[];
};
export type DiagnosticSnapshot = DetectionDiagnostics & {
  chord?: LiveChordDiagnostics | null;
  processingMs: number;
  averageMs: number;
  peakMs: number;
  queueMs: number;
  frameMs: number;
  flatnessWindowMs: number;
  displayed: number[];
};
export function createDetectionDiagnostics(): DetectionDiagnostics {
  return { rmsDb: -Infinity, floorDb: -Infinity, snrDb: 0, flatness: null, clipping: 0,
    activationDb: -Infinity, releaseDb: -Infinity, calibration: 'collecting', calibrationMs: 0,
    gateReason: 'Waiting for audio', peaks: 0, candidates: [] };
}
export const toDb = (rms: number) => 20 * Math.log10(Math.max(1e-12, rms));

// Power spectral flatness: geometric / arithmetic mean over the analyzed band.
export function spectralFlatness(magnitudes: Float32Array, start = 1, end = magnitudes.length - 1) {
  let total = 0, logs = 0;
  for (let i = start; i <= end; i++) {
    const power = magnitudes[i] ** 2;
    total += power;
    logs += Math.log(Math.max(1e-24, power));
  }
  const count = end - start + 1;
  return total > 1e-20 ? Math.min(1, Math.exp(logs / count) / (total / count)) : null;
}

// Evidence-based per-note threshold, not an amplitude/gain change. Weak unsupported
// peaks need more evidence in a noisy spectrum; harmonic voices keep a lower floor.
export function adaptiveConfidence(snrDb: number, flatness: number, harmonics: number, sensitivity: 'low' | 'normal' | 'high') {
  const base = harmonics > 0 ? 0.65 : 0.85;
  const noisePenalty = Math.max(0, (12 - snrDb) / 12) * 0.06 + flatness * 0.08;
  const setting = sensitivity === 'low' ? 0.03 : sensitivity === 'high' ? -0.02 : 0;
  return Math.max(0.65, Math.min(0.96, base + noisePenalty + setting));
}

// Localized ringing and gliding speech can pass a global peak threshold. Measure
// support in three existing subwindows; no look-ahead or additional frame smoothing.
export function tonalCoverage(samples: Float32Array, rate: number, frequency: number) {
  const length = Math.floor(samples.length / 3);
  const stride = Math.max(1, Math.floor(rate / 16000));
  const step = 2 * Math.PI * frequency * stride / rate;
  const cosine = Math.cos(step), sine = Math.sin(step);
  let minimum = Infinity, maximum = 0;
  for (let block = 0; block < 3; block++) {
    let real = 0, imaginary = 0, x = 1, y = 0;
    for (let i = block * length; i < (block + 1) * length; i += stride) {
      real += samples[i] * x;
      imaginary += samples[i] * y;
      const next = x * cosine - y * sine;
      y = y * cosine + x * sine;
      x = next;
    }
    const power = real * real + imaginary * imaginary;
    minimum = Math.min(minimum, power);
    maximum = Math.max(maximum, power);
  }
  return maximum > 1e-20 ? minimum / maximum : 0;
}
