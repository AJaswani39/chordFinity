import { tonalCoverage, type DetectionDiagnostics } from './diagnostics.ts';
import { frequencyToMidi } from '../music/notes.ts';
import { createNoiseGate, periodicAgreement, SENSITIVITY, type MicrophoneSensitivity } from './noise.ts';

export type Pitch = { frequency: number; confidence: number };
export type PitchDetector = (samples: Float32Array, sampleRate: number) => Pitch | null;
export type PitchReading = Pitch & { midi: number };
export const STRONG_PITCH_CONFIDENCE = 0.95;

const MIN_FREQUENCY = 27.5 / 2 ** (1 / 24);
const MAX_FREQUENCY = 4186.009 * 2 ** (1 / 24);
const YIN_THRESHOLD = 0.15;
const NOISY_YIN_THRESHOLD = 0.26;
// Quiet microphone inputs can still carry a clear pitch. YIN rejects nonperiodic audio above this floor.
const WINDOW_MS = 80;
const ATTACK_WINDOW_MS = 40;
const HOP_MS = 40;
const ATTACK_HOP_MS = 18;
const RELEASE_FRAMES = 3;

export function createYinDetector(sensitivity: MicrophoneSensitivity = 'normal', diagnostics?: DetectionDiagnostics): PitchDetector {
  let filtered = new Float32Array(0);
  let differences = new Float64Array(0);

  const gate = createNoiseGate(sensitivity, diagnostics);
  const detect: PitchDetector = (samples, sampleRate) => {
    if (sampleRate < 2 * MAX_FREQUENCY || samples.length < sampleRate * 0.035) return null;
    if (filtered.length !== samples.length) filtered = new Float32Array(samples.length);

    // Remove DC and attenuate broadband hiss before comparing periods.
    const alpha = Math.exp((-2 * Math.PI * 15) / sampleRate);
    const lowPass = 1 - Math.exp((-2 * Math.PI * 3000) / sampleRate);
    let previousInput = samples[0];
    let previousOutput = 0;
    let smoothed = 0;
    let energy = 0;
    for (let index = 0; index < samples.length; index++) {
      const input = samples[index];
      const output = alpha * (previousOutput + input - previousInput);
      smoothed += lowPass * (output - smoothed);
      filtered[index] = smoothed;
      energy += smoothed * smoothed;
      previousInput = input;
      previousOutput = output;
    }
    if (!Number.isFinite(energy) || energy < (SENSITIVITY[sensitivity].floor * 0.65) ** 2 * samples.length) return null;

    function findPitch(start: number, threshold: number): Pitch | null {
      const length = filtered.length - start;
      const maxLag = Math.min(Math.ceil(sampleRate / MIN_FREQUENCY) + 1, Math.floor(length / 2));
      const comparisonLength = length - maxLag;
      if (differences.length <= maxLag) differences = new Float64Array(maxLag + 1);
      // YIN uses a fixed comparison window and the first sufficiently periodic trough.
      let cumulative = 0;
      let bestLag = 0;
      let bestScore = threshold;
      // Compare fewer sample pairs while keeping full sample-by-sample lag resolution.
      const stride = Math.max(1, Math.floor(sampleRate / 16000));
      for (let lag = 1; lag <= maxLag; lag++) {
        let difference = 0;
        for (let index = start; index < start + comparisonLength; index += stride) {
          const delta = filtered[index] - filtered[index + lag];
          difference += delta * delta;
        }
        differences[lag] = difference;
        cumulative += difference;
        const normalized = cumulative > 0 ? (difference * lag) / cumulative : 1;

        if (normalized < bestScore && lag >= 2) {
          bestLag = lag;
          bestScore = normalized;
        }
        // Noise can produce small local minima on the approach to the true trough.
        if (bestLag > 0 && bestLag < lag && (normalized >= threshold || lag === maxLag)) {
          const period = bestLag;
          const left = differences[period - 1];
          const center = differences[period];
          const right = differences[period + 1];
          const curvature = left - 2 * center + right;
          const offset = curvature > 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curvature))) : 0;
          const frequency = sampleRate / (period + offset);
          return frequency >= MIN_FREQUENCY && frequency <= MAX_FREQUENCY
            ? { frequency, confidence: 1 - bestScore }
            : null;
        }
      }
      return null;
    }

    // A recent window reacts to note attacks without waiting for older audio to roll out.
    // The full window covers the bass register and gives noisy notes more evidence.
    const recentStart = Math.max(0, filtered.length - Math.ceil(sampleRate * ATTACK_WINDOW_MS / 1000));
    if (recentStart > 0) {
      const recent = findPitch(recentStart, YIN_THRESHOLD);
      if (recent) return recent;
    }
    return findPitch(0, NOISY_YIN_THRESHOLD);
  };
  let previousLength = 0;
  return (samples, rate) => {
    const state = gate.inspect(samples, rate);
    const pitch = state.allowed ? detect(samples, rate) : null;
    const agreement = pitch ? periodicAgreement(samples, rate, pitch.frequency) : 0;
    const coverage = pitch ? tonalCoverage(samples, rate, pitch.frequency) : 0;
    const threshold = 0.74 + Math.max(0, (12 - state.snrDb) / 12) * 0.06;
    const reason = !state.allowed ? state.reason : !pitch ? 'No periodic pitch' :
      pitch.confidence < threshold ? 'Low pitch confidence' : agreement < 0.65 ? 'Inconsistent periods' :
      coverage < 0.12 ? 'Localized or changing tone' : 'Detector accepted';
    const accepted = reason === 'Detector accepted' ? pitch : null;
    if (diagnostics) {
      diagnostics.gateReason = reason;
      if (pitch) diagnostics.candidates.push({ midi: frequencyToMidi(pitch.frequency) ?? -1,
        frequency: pitch.frequency, confidence: pitch.confidence, threshold,
        harmonicSupport: null, periodicity: agreement, coverage, accepted: !!accepted, reason });
    }
    gate.observe(state.rms, !!accepted, (previousLength ? 40 : samples.length / rate * 1000));
    previousLength = samples.length;
    return accepted;
  };
}

export function createPitchTracker() {
  let active: PitchReading | null = null;
  let candidateMidi: number | null = null;
  let agreement = 0;
  let strongAgreement = 0;
  let missing = 0;

  return (reading: PitchReading | null): PitchReading | null => {
    if (reading && (!Number.isFinite(reading.confidence) || reading.confidence < 0.74)) reading = null;
    if (!reading) {
      candidateMidi = null;
      agreement = 0;
      strongAgreement = 0;
      if (++missing >= RELEASE_FRAMES) active = null;
      return active;
    }

    missing = 0;
    if (active?.midi === reading.midi) {
      candidateMidi = null;
      agreement = 0;
      strongAgreement = 0;
      active = {
        midi: active.midi,
        frequency: active.frequency * 0.7 + reading.frequency * 0.3,
        confidence: active.confidence * 0.7 + reading.confidence * 0.3,
      };
    } else {
      const sameCandidate = reading.midi === candidateMidi;
      agreement = sameCandidate ? agreement + 1 : 1;
      strongAgreement = reading.confidence >= STRONG_PITCH_CONFIDENCE
        ? (sameCandidate ? strongAgreement : 0) + 1
        : 0;
      candidateMidi = reading.midi;
      if (strongAgreement >= 2 || agreement >= 3) active = reading;
    }
    return active;
  };
}

export function createPitchFrameBuffer(
  onFrame: (frame: Float32Array, sampleRate: number) => boolean | void,
) {
  let rate = 0;
  let frame = new Float32Array(0);
  let filled = 0;
  let hop = 0;
  let attackHop = 0;
  let target = 0;

  return (samples: Float32Array, sampleRate: number, channels: number, discontinuity = false) => {
    if (sampleRate < 2 * MAX_FREQUENCY || !Number.isFinite(sampleRate) || channels < 1) return;
    if (rate !== sampleRate || discontinuity) {
      rate = sampleRate;
      frame = new Float32Array(Math.ceil(rate * WINDOW_MS / 1000));
      hop = Math.ceil(rate * HOP_MS / 1000);
      attackHop = Math.ceil(rate * ATTACK_HOP_MS / 1000);
      filled = 0;
      target = Math.ceil(rate * ATTACK_WINDOW_MS / 1000);
    }

    for (let index = 0; index < samples.length; index += channels) {
      frame[filled++] = samples[index];
      if (filled === target) {
        // Confirm a promising onset within one native buffer when possible.
        const window = filled === frame.length ? frame : frame.subarray(0, filled);
        const nextHop = onFrame(window, rate) ? attackHop : hop;
        const overflow = Math.max(0, filled + nextHop - frame.length);
        if (overflow > 0) frame.copyWithin(0, overflow, filled);
        target = Math.min(frame.length, filled + nextHop);
        filled -= overflow;
      }
    }
  };
}
