export type Pitch = { frequency: number; confidence: number };
export type PitchDetector = (samples: Float32Array, sampleRate: number) => Pitch | null;
export type PitchReading = Pitch & { midi: number };

const MIN_FREQUENCY = 27.5 / 2 ** (1 / 24);
const MAX_FREQUENCY = 4186.009 * 2 ** (1 / 24);
const YIN_THRESHOLD = 0.15;
// Quiet microphone inputs can still carry a clear pitch. YIN rejects nonperiodic audio above this floor.
const MIN_RMS = 10 ** (-72 / 20);
const WINDOW_MS = 80;
const HOP_MS = 40;
const ATTACK_HOP_MS = 18;
const RELEASE_FRAMES = 3;

export function createYinDetector(): PitchDetector {
  let filtered = new Float32Array(0);
  let differences = new Float64Array(0);

  return (samples, sampleRate) => {
    const maxLag = Math.ceil(sampleRate / MIN_FREQUENCY) + 1;
    const comparisonLength = samples.length - maxLag;
    if (sampleRate < 2 * MAX_FREQUENCY || comparisonLength < maxLag) return null;
    if (filtered.length !== samples.length) filtered = new Float32Array(samples.length);
    if (differences.length !== maxLag + 1) differences = new Float64Array(maxLag + 1);

    // A 15 Hz high-pass removes DC and reduces rumble below the lowest piano note.
    const alpha = Math.exp((-2 * Math.PI * 15) / sampleRate);
    let previousInput = samples[0];
    let previousOutput = 0;
    let energy = 0;
    for (let index = 0; index < samples.length; index++) {
      const input = samples[index];
      const output = alpha * (previousOutput + input - previousInput);
      filtered[index] = output;
      energy += output * output;
      previousInput = input;
      previousOutput = output;
    }
    if (!Number.isFinite(energy) || energy < MIN_RMS ** 2 * samples.length) return null;

    // YIN uses a fixed comparison window and the first sufficiently periodic trough.
    let cumulative = 0;
    let previousNormalized = 1;
    let descending = false;
    // Compare fewer sample pairs while keeping full sample-by-sample lag resolution.
    const stride = Math.max(1, Math.floor(sampleRate / 16000));
    for (let lag = 1; lag <= maxLag; lag++) {
      let difference = 0;
      for (let index = 0; index < comparisonLength; index += stride) {
        const delta = filtered[index] - filtered[index + lag];
        difference += delta * delta;
      }
      differences[lag] = difference;
      cumulative += difference;
      const normalized = cumulative > 0 ? (difference * lag) / cumulative : 1;

      if (descending && normalized >= previousNormalized && previousNormalized < YIN_THRESHOLD) {
        const period = lag - 1;
        const left = differences[period - 1];
        const center = differences[period];
        const right = differences[period + 1];
        const curvature = left - 2 * center + right;
        const offset = curvature > 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curvature))) : 0;
        const frequency = sampleRate / (period + offset);
        return frequency >= MIN_FREQUENCY && frequency <= MAX_FREQUENCY
          ? { frequency, confidence: 1 - previousNormalized }
          : null;
      }
      descending = normalized < previousNormalized;
      previousNormalized = normalized;
    }
    return null;
  };
}

export function createPitchTracker() {
  let active: PitchReading | null = null;
  let candidateMidi: number | null = null;
  let agreement = 0;
  let missing = 0;

  return (reading: PitchReading | null): PitchReading | null => {
    if (!reading) {
      candidateMidi = null;
      agreement = 0;
      if (++missing >= RELEASE_FRAMES) active = null;
      return active;
    }

    missing = 0;
    if (active?.midi === reading.midi) {
      candidateMidi = null;
      agreement = 0;
      active = {
        midi: active.midi,
        frequency: active.frequency * 0.7 + reading.frequency * 0.3,
        confidence: active.confidence * 0.7 + reading.confidence * 0.3,
      };
    } else {
      agreement = reading.midi === candidateMidi ? agreement + 1 : 1;
      candidateMidi = reading.midi;
      const requiredFrames = active === null && reading.confidence >= 0.95 ? 2 : 3;
      if (agreement >= requiredFrames) active = reading;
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

  return (samples: Float32Array, sampleRate: number, channels: number) => {
    if (sampleRate < 2 * MAX_FREQUENCY || !Number.isFinite(sampleRate) || channels < 1) return;
    if (rate !== sampleRate) {
      rate = sampleRate;
      frame = new Float32Array(Math.ceil(rate * WINDOW_MS / 1000));
      hop = Math.ceil(rate * HOP_MS / 1000);
      attackHop = Math.ceil(rate * ATTACK_HOP_MS / 1000);
      filled = 0;
    }

    for (let index = 0; index < samples.length; index += channels) {
      frame[filled++] = samples[index];
      if (filled === frame.length) {
        // Confirm a promising onset within one native buffer when possible.
        const nextHop = onFrame(frame, rate) ? attackHop : hop;
        frame.copyWithin(0, nextHop);
        filled = frame.length - nextHop;
      }
    }
  };
}
