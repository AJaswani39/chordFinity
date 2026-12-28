import { adaptiveConfidence, spectralFlatness, tonalCoverage, type DetectionDiagnostics } from './diagnostics.ts';
import { createNoiseGate, type MicrophoneSensitivity } from './noise.ts';
import { frequencyToMidi, MAX_PIANO_MIDI, midiToFrequency, MIN_PIANO_MIDI } from '../music/notes.ts';
import type { PitchReading } from './pitch';
import { createSpectrum } from './spectrum.ts';

export type PolyphonicConfig = {
  sensitivity: MicrophoneSensitivity;
  maxNotes: number;
  minRms: number;
  minPeakRatio: number;
  noiseFloorMultiplier: number;
  harmonicSubtraction: number;
  onsetFrames: number;
  releaseFrames: number;
};

export const DEFAULT_POLYPHONIC_CONFIG: Readonly<PolyphonicConfig> = {
  sensitivity: 'normal',
  maxNotes: 7,
  minRms: 0.0001,
  minPeakRatio: 0.04,
  noiseFloorMultiplier: 8,
  harmonicSubtraction: 1,
  onsetFrames: 2,
  releaseFrames: 3,
};

export const SPECTRAL_WINDOW = 8192;
export const SPECTRAL_HOP = 2048;

const KEY_COUNT = MAX_PIANO_MIDI - MIN_PIANO_MIDI + 1;
const LOWEST_FREQUENCY = midiToFrequency(MIN_PIANO_MIDI);
// Upper bounds for typical piano partials relative to the fundamental.
const OVERTONE_RATIOS = [0.62, 0.40, 0.27, 0.20, 0.15, 0.12, 0.10, 0.08, 0.07, 0.06, 0.05];
const HARMONIC_COUNT = OVERTONE_RATIOS.length;
const HARMONIC_WEIGHTS = OVERTONE_RATIOS.map((_, index) => 0.9 / Math.sqrt(index + 2));

export function createPolyphonicDetector(options: Partial<PolyphonicConfig> = {}, diagnostics?: DetectionDiagnostics) {
  const config = { ...DEFAULT_POLYPHONIC_CONFIG, ...options };
  const spectrum = createSpectrum(SPECTRAL_WINDOW);
  const peakFrequencies = new Float32Array(SPECTRAL_WINDOW);
  const residual = new Float32Array(SPECTRAL_WINDOW);
  const fundamentals = new Int32Array(KEY_COUNT);
  const harmonicPeaks = new Int32Array(KEY_COUNT * HARMONIC_COUNT);
  // Reused result array. Consumers should copy readings they need to retain across frames.
  const readings: PitchReading[] = [];
  const reusableNotes = Array.from({ length: config.maxNotes }, (): PitchReading => ({
    midi: 0,
    frequency: 0,
    confidence: 0,
  }));

  const gate = createNoiseGate(config.sensitivity, diagnostics);
  let snrDb = 0;
  let flatness = 0;
  const detect = (samples: Float32Array, sampleRate: number): readonly PitchReading[] => {
    readings.length = 0;
    if (samples.length !== SPECTRAL_WINDOW || !Number.isFinite(sampleRate) || sampleRate <= 0) {
      return readings;
    }
    let energy = 0;
    let mean = 0;
    for (const sample of samples) {
      mean += sample;
      energy += sample * sample;
    }
    mean /= samples.length;
    if (energy / samples.length - mean * mean < config.minRms ** 2 || !Number.isFinite(energy)) {
      return readings;
    }

    const magnitudes = spectrum(samples);
    const measuredFlatness = spectralFlatness(magnitudes);
    flatness = measuredFlatness ?? 0;
    if (diagnostics) diagnostics.flatness = measuredFlatness;
    const binHz = sampleRate / (2 * SPECTRAL_WINDOW);
    const lowBin = Math.max(2, Math.floor(LOWEST_FREQUENCY * 0.9 / binHz));
    const highBin = Math.min(magnitudes.length - 2, Math.floor(12000 / binHz));
    let maximum = 0;
    let total = 0;
    for (let bin = lowBin; bin <= highBin; bin++) {
      const magnitude = magnitudes[bin];
      maximum = Math.max(maximum, magnitude);
      total += magnitude;
    }
    const noiseCutoff = config.noiseFloorMultiplier * total / (highBin - lowBin + 1);
    const cutoff = Math.max(noiseCutoff, maximum * config.minPeakRatio);
    if (maximum <= cutoff || flatness > 0.5) {
      if (diagnostics) diagnostics.gateReason = flatness > 0.5 ? 'Noise-like spectrum' : 'No peaks above spectral cutoff';
      return readings;
    }

    fundamentals.fill(-1);
    harmonicPeaks.fill(-1);
    let peakCount = 0;
    for (let bin = lowBin; bin <= highBin; bin++) {
      const magnitude = magnitudes[bin];
      if (magnitude <= cutoff || magnitude <= magnitudes[bin - 1] || magnitude < magnitudes[bin + 1]) continue;

      // Log-parabolic interpolation improves tuning estimates between FFT bins.
      const center = Math.log(magnitude);
      const left = Math.log(Math.max(1e-12, magnitudes[bin - 1]));
      const right = Math.log(Math.max(1e-12, magnitudes[bin + 1]));
      const offset = (left - right) / (2 * (left - 2 * center + right));
      const frequency = (bin + offset) * binHz;
      peakFrequencies[peakCount] = frequency;
      residual[peakCount] = Math.exp(center - 0.25 * (left - right) * offset);

      const midi = frequencyToMidi(frequency);
      if (midi !== null) {
        const key = midi - MIN_PIANO_MIDI;
        const previous = fundamentals[key];
        if (previous < 0 || residual[peakCount] > residual[previous]) fundamentals[key] = peakCount;
      }
      peakCount++;
    }

    if (diagnostics) diagnostics.peaks = peakCount;
    for (let key = 0; key < KEY_COUNT; key++) {
      const fundamental = fundamentals[key];
      if (fundamental < 0) continue;
      const frequency = peakFrequencies[fundamental];
      let cursor = fundamental + 1;
      for (let index = 0; index < HARMONIC_COUNT; index++) {
        const harmonic = index + 2;
        const expected = frequency * harmonic;
        // Permit slight upward stretch from stiff piano strings.
        const tolerance = Math.max(binHz * 0.85, expected * (0.008 + 0.00012 * harmonic ** 2));
        while (cursor + 1 < peakCount && peakFrequencies[cursor + 1] <= expected) cursor++;
        if (cursor + 1 < peakCount &&
          Math.abs(peakFrequencies[cursor + 1] - expected) < Math.abs(peakFrequencies[cursor] - expected)) {
          cursor++;
        }
        if (cursor < peakCount && Math.abs(peakFrequencies[cursor] - expected) <= tolerance) {
          harmonicPeaks[key * HARMONIC_COUNT + index] = cursor++;
        }
      }
    }

    // Rank fundamentals by weighted harmonic summation, then subtract the expected
    // partials before ranking again. Excess energy at a shared partial can form its own note.
    for (let count = 0; count < config.maxNotes; count++) {
      let bestKey = -1;
      let bestScore = 0;
      for (let key = 0; key < KEY_COUNT; key++) {
        const fundamental = fundamentals[key];
        if (fundamental < 0 || residual[fundamental] <= cutoff) continue;
        let score = residual[fundamental];
        const base = key * HARMONIC_COUNT;
        for (let index = 0; index < HARMONIC_COUNT; index++) {
          const peak = harmonicPeaks[base + index];
          if (peak >= 0) score += residual[peak] * HARMONIC_WEIGHTS[index];
        }
        if (score > bestScore) {
          bestKey = key;
          bestScore = score;
        }
      }
      if (bestKey < 0) break;

      const fundamental = fundamentals[bestKey];
      const strength = residual[fundamental];
      const note = reusableNotes[count];
      note.midi = bestKey + MIN_PIANO_MIDI;
      note.frequency = peakFrequencies[fundamental];
      note.confidence = Math.min(0.99, strength / (strength + cutoff));
      let harmonics = 0;
      for (let index = 0; index < HARMONIC_COUNT; index++) {
        const peak = harmonicPeaks[bestKey * HARMONIC_COUNT + index];
        if (peak >= 0 && residual[peak] > cutoff) harmonics++;
      }
      // Harmonic support permits weaker chord voices; isolated peaks need stronger evidence.
      const threshold = adaptiveConfidence(snrDb, flatness, harmonics, config.sensitivity);
      const coverage = tonalCoverage(samples, sampleRate, note.frequency);
      const reason = note.confidence < threshold ? 'Below adaptive note confidence' :
        coverage < 0.12 ? 'Localized or changing tone' : 'Detector accepted';
      const accepted = reason === 'Detector accepted';
      if (diagnostics) diagnostics.candidates.push({ ...note, threshold,
        harmonicSupport: harmonics, periodicity: null, coverage, accepted, reason });
      if (accepted) readings.push(note);
      residual[fundamental] = 0;
      fundamentals[bestKey] = -1;
      const base = bestKey * HARMONIC_COUNT;
      for (let index = 0; index < HARMONIC_COUNT; index++) {
        const peak = harmonicPeaks[base + index];
        if (peak >= 0) {
          residual[peak] = Math.max(0, residual[peak] - strength * OVERTONE_RATIOS[index] * config.harmonicSubtraction);
        }
      }
    }
    return readings;
  };
  return (samples: Float32Array, rate: number): readonly PitchReading[] => {
    const state = gate.inspect(samples, rate);
    snrDb = state.snrDb;
    readings.length = 0;
    const result = state.allowed ? detect(samples, rate) : readings;
    if (diagnostics && state.allowed && result.length === 0 && diagnostics.gateReason === 'Gate open') {
      diagnostics.gateReason = diagnostics.candidates.length ? 'All ranked candidates rejected' : 'No eligible spectral peaks';
    }
    gate.observe(state.rms, result.length > 0, SPECTRAL_HOP / rate * 1000);
    return result;
  };
}

export function createPolyphonicTracker(options: Partial<PolyphonicConfig> = {}) {
  const config = { ...DEFAULT_POLYPHONIC_CONFIG, ...options };
  const present = new Uint8Array(KEY_COUNT);
  const onset = new Uint16Array(KEY_COUNT);
  const release = new Uint16Array(KEY_COUNT);
  const active = new Uint8Array(KEY_COUNT);
  const frequencies = new Float32Array(KEY_COUNT);
  const confidence = new Float32Array(KEY_COUNT);
  let snapshot: readonly PitchReading[] = [];
  let activeCount = 0;
  let frame = 0;

  return (readings: readonly PitchReading[]): readonly PitchReading[] => {
    frame++;
    present.fill(0);
    let membershipChanged = false;
    for (const reading of readings) {
      const key = reading.midi - MIN_PIANO_MIDI;
      if (key < 0 || key >= KEY_COUNT || present[key] || !Number.isFinite(reading.confidence) || reading.confidence < 0.65) continue;
      present[key] = 1;
      release[key] = 0;
      if (active[key]) {
        frequencies[key] += (reading.frequency - frequencies[key]) * 0.35;
        confidence[key] += (reading.confidence - confidence[key]) * 0.35;
      } else {
        frequencies[key] = reading.frequency;
        confidence[key] = reading.confidence;
        onset[key] = Math.min(config.onsetFrames, onset[key] + 1);
      }
    }
    for (let key = 0; key < KEY_COUNT; key++) {
      if (present[key]) continue;
      onset[key] = 0;
      if (active[key] && ++release[key] >= config.releaseFrames) {
        active[key] = 0;
        activeCount--;
        membershipChanged = true;
      }
    }
    // Add newly stable notes in detector strength order after releasing old notes.
    for (const reading of readings) {
      const key = reading.midi - MIN_PIANO_MIDI;
      if (key < 0 || key >= KEY_COUNT || !present[key] || active[key] || onset[key] < config.onsetFrames) continue;
      if (activeCount >= config.maxNotes) break;
      active[key] = 1;
      activeCount++;
      membershipChanged = true;
    }
    if (!membershipChanged && (activeCount === 0 || frame % 4 !== 0)) return snapshot;

    // Membership changes are immediate. Throttle incidental confidence changes.
    if (!membershipChanged && snapshot.every(({ midi, confidence: previous }) =>
      Math.round(confidence[midi - MIN_PIANO_MIDI] * 100) / 100 === previous,
    )) return snapshot;

    const next: PitchReading[] = [];
    for (let key = 0; key < KEY_COUNT; key++) {
      if (!active[key]) continue;
      next.push({
        midi: key + MIN_PIANO_MIDI,
        frequency: frequencies[key],
        confidence: Math.round(confidence[key] * 100) / 100,
      });
    }
    snapshot = next;
    return snapshot;
  };
}

export function createSpectralFrameBuffer(
  onFrame: (frame: Float32Array, sampleRate: number) => void,
) {
  const frame = new Float32Array(SPECTRAL_WINDOW);
  let rate = 0;
  let filled = 0;

  return (samples: Float32Array, sampleRate: number, channels: number, discontinuity = false) => {
    if (rate !== sampleRate || discontinuity) {
      rate = sampleRate;
      filled = 0;
    }
    for (let index = 0; index < samples.length; index += channels) {
      frame[filled++] = samples[index];
      if (filled === frame.length) {
        onFrame(frame, rate);
        frame.copyWithin(0, SPECTRAL_HOP);
        filled = frame.length - SPECTRAL_HOP;
      }
    }
  };
}
