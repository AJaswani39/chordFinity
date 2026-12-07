const assert = require('node:assert/strict');
const { test } = require('node:test');
const { midiToFrequency } = require('../src/music/notes.ts');
const {
  createPolyphonicDetector,
  createPolyphonicTracker,
  createSpectralFrameBuffer,
  SPECTRAL_HOP,
  SPECTRAL_WINDOW,
} = require('../src/audio/polyphonic.ts');

const RATE = 48000;
const PIANO_PARTIALS = [1, 0.50, 0.30, 0.17, 0.10, 0.08, 0.06, 0.04, 0.035, 0.028, 0.025, 0.02];

function synthesize(notes, { amplitudes, partials = PIANO_PARTIALS, rate = RATE, noise = 0 } = {}) {
  const frame = new Float32Array(SPECTRAL_WINDOW);
  let random = 313;
  for (let index = 0; index < frame.length; index++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    frame[index] = noise * (2 * random / 2 ** 32 - 1);
  }
  notes.forEach((midi, noteIndex) => {
    const amplitude = amplitudes?.[noteIndex] ?? 0.12 * (1 - 0.08 * noteIndex);
    partials.forEach((weight, overtone) => {
      const frequency = midiToFrequency(midi) * (overtone + 1) * Math.sqrt(1 + 0.00006 * overtone ** 2);
      if (frequency >= rate / 2) return;
      const angular = 2 * Math.PI * frequency / rate;
      const phase = 0.17 * noteIndex + 0.4 * overtone;
      const decay = 45000 / (1 + overtone * 0.10);
      for (let index = 0; index < frame.length; index++) {
        frame[index] += amplitude * weight * Math.sin(angular * index + phase) * Math.exp(-index / decay);
      }
    });
  });
  return frame;
}

function midiList(readings) {
  return readings.map(({ midi }) => midi).sort((a, b) => a - b);
}

test('detects clean single notes across the piano at microphone sample rates', () => {
  const detect = createPolyphonicDetector();
  for (const rate of [44100, RATE]) {
    for (const midi of [21, 36, 60, 84, 108]) {
      const readings = detect(synthesize([midi], { partials: [1], rate }), rate);
      assert.deepEqual(midiList(readings), [midi]);
      assert.ok(Math.abs(1200 * Math.log2(readings[0].frequency / midiToFrequency(midi))) < 15);
    }
  }
});

test('distinguishes an octave pair from overtones of one piano note', () => {
  const detect = createPolyphonicDetector();
  assert.deepEqual(midiList(detect(synthesize([48]), RATE)), [48]);
  assert.deepEqual(midiList(detect(synthesize([48, 60]), RATE)), [48, 60]);
  assert.deepEqual(midiList(detect(synthesize([36, 43, 48]), RATE)), [36, 43, 48]);

  // Without subtraction, several partials are incorrectly reported as fundamentals.
  const summationOnly = createPolyphonicDetector({ harmonicSubtraction: 0 });
  assert.ok(summationOnly(synthesize([48]), RATE).length > 1);
});

for (const [label, notes] of [
  ['perfect fifth', [60, 67]],
  ['major third', [60, 64]],
  ['minor third', [60, 63]],
  ['major triad', [60, 64, 67]],
  ['minor triad', [58, 61, 65]],
  ['dominant seventh', [48, 64, 67, 70]],
  ['major seventh sharp eleven', [53, 57, 60, 64, 71]],
  ['minor eleventh', [46, 61, 65, 68, 72, 75]],
]) {
  test(`identifies all pitches of a ${label} with decaying piano partials`, () => {
    const detect = createPolyphonicDetector();
    const readings = detect(synthesize(notes), RATE);
    assert.deepEqual(midiList(readings), notes);
    assert.ok(readings.every(({ confidence }) => confidence > 0 && confidence < 1));
  });
}

test('finds a quieter note in background noise and rejects noise or silence alone', () => {
  const detect = createPolyphonicDetector();
  const frame = synthesize([60, 64, 67], { amplitudes: [0.18, 0.033, 0.09], noise: 0.011 });
  const readings = detect(frame, RATE);
  assert.deepEqual(midiList(readings), [60, 64, 67]);
  assert.ok(readings.find(({ midi }) => midi === 60).confidence > readings.find(({ midi }) => midi === 64).confidence);
  assert.deepEqual(detect(synthesize([], { noise: 0.08 }), RATE), []);
  assert.deepEqual(detect(new Float32Array(SPECTRAL_WINDOW), RATE), []);
  assert.deepEqual(detect(new Float32Array(SPECTRAL_WINDOW).fill(0.1), RATE), []);
});

test('tracks independent onsets and releases, ignores duplicate notes, and holds the same snapshot', () => {
  const track = createPolyphonicTracker();
  const c = { midi: 60, frequency: 261.6, confidence: 0.94 };
  const e = { midi: 64, frequency: 329.6, confidence: 0.92 };
  assert.deepEqual(track([c, c]), []);
  const first = track([c]);
  assert.deepEqual(midiList(first), [60]);
  assert.equal(track([c, e]), first);
  assert.deepEqual(midiList(track([c, e])), [60, 64]);
  assert.deepEqual(midiList(track([e])), [60, 64]);
  assert.deepEqual(midiList(track([e])), [60, 64]);
  assert.deepEqual(midiList(track([e])), [64]);
  assert.deepEqual(midiList(track([])), [64]);
  assert.deepEqual(midiList(track([])), [64]);
  assert.deepEqual(track([]), []);
});

test('enforces configured note and onset limits', () => {
  const detect = createPolyphonicDetector({ maxNotes: 2 });
  const track = createPolyphonicTracker({ maxNotes: 1, onsetFrames: 1 });
  const readings = detect(synthesize([60, 64, 67]), RATE);
  assert.equal(readings.length, 2);
  assert.equal(track(readings).length, 1);
});

test('assembles overlapping spectral windows and drops partial windows across a PCM gap', () => {
  const starts = [];
  const push = createSpectralFrameBuffer((frame, rate) => starts.push([frame[0], rate]));
  const ramp = Float32Array.from({ length: SPECTRAL_WINDOW + SPECTRAL_HOP }, (_, index) => index);
  push(ramp.subarray(0, 5000), RATE, 1);
  assert.deepEqual(starts, []);
  push(ramp.subarray(5000), RATE, 1);
  assert.deepEqual(starts, [[0, RATE], [SPECTRAL_HOP, RATE]]);
  push(ramp.subarray(0, SPECTRAL_WINDOW - 1), RATE, 1, true);
  assert.equal(starts.length, 2);
  push(ramp.subarray(SPECTRAL_WINDOW - 1, SPECTRAL_WINDOW), RATE, 1);
  assert.deepEqual(starts[2], [0, RATE]);
});

test('confirms a recorded-length synthetic chord across PCM packets and clears it after silence', () => {
  const detect = createPolyphonicDetector();
  const track = createPolyphonicTracker();
  let snapshot = [];
  const push = createSpectralFrameBuffer((frame, rate) => {
    snapshot = track(detect(frame, rate));
  });
  const chord = [60, 64, 67];
  const samples = Float32Array.from({ length: 14400 }, (_, index) =>
    chord.reduce((sum, midi, voice) =>
      sum + 0.11 * Math.sin(2 * Math.PI * midiToFrequency(midi) * index / RATE + voice * 0.3), 0),
  );
  push(samples.subarray(0, 4800), RATE, 1);
  push(samples.subarray(4800, 9600), RATE, 1);
  assert.deepEqual(snapshot, []);
  push(samples.subarray(9600), RATE, 1);
  assert.deepEqual(midiList(snapshot), chord);
  push(new Float32Array(14400), RATE, 1);
  assert.deepEqual(snapshot, []);
});
