const assert = require('node:assert/strict');
const { setTimeout: waitForTimer } = require('node:timers/promises');
const { test } = require('node:test');
const { createPitchFrameBuffer, createPitchTracker, createYinDetector } = require('../src/audio/pitch.ts');
const { createPcmWorkQueue, decodePcm16 } = require('../src/audio/pcm.ts');
const { frequencyToMidi, midiToFrequency } = require('../src/music/notes.ts');

const RATE = 48000;

function tone(frequency, rate = RATE, amplitude = 0.4) {
  return Float32Array.from({ length: Math.ceil(rate * 80 / 1000) }, (_, index) =>
    amplitude * Math.sin(2 * Math.PI * frequency * index / rate),
  );
}

test('stop cancels pending PCM work and a new session starts with an empty queue', async () => {
  const queue = createPcmWorkQueue();
  const processed = [];
  queue.enqueue((dropped) => processed.push(['stopped session', dropped]));
  queue.cancel();
  await waitForTimer(0);
  assert.deepEqual(processed, []);

  queue.enqueue((dropped) => processed.push(['stale buffer', dropped]));
  queue.enqueue((dropped) => processed.push(['latest buffer', dropped]));
  assert.deepEqual(processed, []);
  await waitForTimer(0);
  queue.enqueue((dropped) => processed.push(['next buffer', dropped]));
  await waitForTimer(0);
  assert.deepEqual(processed, [['latest buffer', true], ['next buffer', false]]);
});

test('decodes little-endian PCM and preserves quiet pitch through 16-bit capture', () => {
  assert.deepEqual(
    [...decodePcm16(Uint8Array.of(0, 128, 0, 0, 0, 64, 255, 127).buffer)],
    [-1, 0, 0.5, 32767 / 32768],
  );
  assert.equal(decodePcm16(new ArrayBuffer(0)), null);
  assert.equal(decodePcm16(new ArrayBuffer(3)), null);

  const samples = tone(261.63, RATE, Math.SQRT2 * 10 ** (-61 / 20));
  const raw = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((sample, index) => raw.setInt16(index * 2, Math.round(sample * 32768), true));
  const result = createYinDetector()(decodePcm16(raw.buffer), RATE);
  assert.ok(result);
  assert.equal(frequencyToMidi(result.frequency), 60);
});

test('uses the nearest piano note and rejects unsupported frequencies', () => {
  assert.equal(frequencyToMidi(27.5), 21);
  assert.equal(frequencyToMidi(445), 69);
  assert.equal(frequencyToMidi(455), 70);
  assert.equal(frequencyToMidi(4186), 108);
  for (const frequency of [0, 20, 4500, NaN, Infinity]) {
    assert.equal(frequencyToMidi(frequency), null);
  }
});

test('detects each piano key from A0 through C8', () => {
  const detect = createYinDetector();
  for (let midi = 21; midi <= 108; midi++) {
    const frequency = midiToFrequency(midi);
    const result = detect(tone(frequency), RATE);
    assert.ok(result, `No pitch for MIDI ${midi}`);
    assert.equal(frequencyToMidi(result.frequency), midi);
    assert.ok(Math.abs(1200 * Math.log2(result.frequency / frequency)) < 10);
    assert.ok(result.confidence > 0.9);
  }
});

test('tracks the fundamental of a harmonic-rich signal at the actual sample rate', () => {
  const rate = 44100;
  const frequency = 110;
  const samples = tone(frequency, rate, 0.2);
  for (let index = 0; index < samples.length; index++) {
    const phase = 2 * Math.PI * frequency * index / rate;
    samples[index] += 0.36 * Math.sin(2 * phase) + 0.16 * Math.sin(3 * phase);
  }
  const result = createYinDetector()(samples, rate);
  assert.ok(result);
  assert.equal(frequencyToMidi(result.frequency), 45);
});

test('rejects silence, DC, quiet signals, unpitched noise and out-of-range tones', () => {
  const detect = createYinDetector();
  const frame = new Float32Array(RATE * 0.085);
  assert.equal(detect(frame, RATE), null);
  assert.equal(detect(frame.fill(0.25), RATE), null);
  assert.equal(detect(tone(440, RATE, 0.0001), RATE), null);
  let seed = 42;
  for (let index = 0; index < frame.length; index++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    frame[index] = seed / 2 ** 32 - 0.5;
  }
  assert.equal(detect(frame, RATE), null);
  assert.equal(detect(frame.map((sample) => sample * 0.003), RATE), null);
  assert.equal(detect(tone(20), RATE), null);
  assert.equal(detect(tone(6000), RATE), null);
});

test('detects a piano tone at the reported microphone level of -61 dBFS', () => {
  const rms = 10 ** (-61 / 20);
  const detect = createYinDetector();
  for (const midi of [21, 60, 108]) {
    const result = detect(tone(midiToFrequency(midi), RATE, Math.SQRT2 * rms), RATE);
    assert.ok(result, `No quiet pitch for MIDI ${midi}`);
    assert.equal(frequencyToMidi(result.frequency), midi);
  }
});

test('finds the correct C4 trough in a -45 dBFS signal mixed with broadband noise', () => {
  const frame = tone(261.63);
  let seed = 23;
  let energy = 0;
  for (let index = 0; index < frame.length; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    frame[index] += 0.4 * 0.55 * (seed / 2 ** 32 - 0.5) * Math.sqrt(6);
    energy += frame[index] ** 2;
  }
  const scale = 10 ** (-45 / 20) / Math.sqrt(energy / frame.length);
  const result = createYinDetector()(frame.map((sample) => sample * scale), RATE);
  assert.ok(result);
  assert.equal(frequencyToMidi(result.frequency), 60);
});

test('confirms C4 starting halfway through a microphone buffer after silence', () => {
  const detect = createYinDetector();
  const track = createPitchTracker();
  let midi = null;
  const push = createPitchFrameBuffer((frame, rate) => {
    const pitch = detect(frame, rate);
    const candidateMidi = pitch ? frequencyToMidi(pitch.frequency) : null;
    const reading = track(candidateMidi === null ? null : { ...pitch, midi: candidateMidi });
    midi = reading?.midi ?? null;
    return !reading && candidateMidi !== null && pitch.confidence >= 0.95;
  });
  const samples = Float32Array.from({ length: 14400 }, (_, index) =>
    index < 7200 ? 0 : 0.004 * Math.sin(2 * Math.PI * 261.63 * (index - 7200) / RATE),
  );
  push(samples.subarray(0, 4800), RATE, 1);
  assert.equal(midi, null);
  push(samples.subarray(4800, 9600), RATE, 1);
  push(samples.subarray(9600), RATE, 1);
  assert.equal(midi, 60);
});

test('assembles overlapping PCM frames from chunks and resets when the sample rate changes', () => {
  const lengths = [];
  const push = createPitchFrameBuffer((frame, rate) => {
    lengths.push([frame.length, rate, frame[0]]);
  });
  const ramp = Float32Array.from({ length: 5760 }, (_, index) => index);
  push(ramp.subarray(0, 2000), RATE, 1);
  assert.deepEqual(lengths, [[1920, RATE, 0]]);
  push(ramp.subarray(2000), RATE, 1);
  assert.deepEqual(lengths, [[1920, RATE, 0], [3840, RATE, 0], [3840, RATE, 1920]]);
  push(new Float32Array(1763), 44100, 1);
  assert.equal(lengths.length, 3);
  push(new Float32Array(1), 44100, 1);
  assert.deepEqual(lengths[3], [1764, 44100, 0]);
});

test('debounces note onset, transitions, and silence, and smooths frequency jitter', () => {
  const track = createPitchTracker();
  const a = { midi: 69, frequency: 440, confidence: 0.94 };
  const b = { midi: 71, frequency: 494, confidence: 0.94 };
  assert.equal(track(a), null);
  assert.equal(track(a), null);
  assert.equal(track(a), a);
  assert.equal(track(b), a);
  assert.equal(track({ ...a, frequency: 442 }).frequency, 440.6);
  assert.equal(track(b).midi, a.midi);
  assert.equal(track(b).midi, a.midi);
  assert.equal(track(b), b);
  for (let frame = 0; frame < 2; frame++) assert.equal(track(null), b);
  assert.equal(track(null), null);
});

test('confirms a strong change in two frames while an isolated frame leaves the staff stable', () => {
  const track = createPitchTracker();
  const c = { midi: 60, frequency: 261.63, confidence: 0.98 };
  const e = { midi: 64, frequency: 329.63, confidence: 0.97 };
  assert.equal(track(c), null);
  assert.equal(track(c), c);
  assert.equal(track(e), c);
  assert.equal(track(e), e);

  assert.equal(track({ ...c, confidence: 0.85 }), e);
  assert.equal(track(c), e);
  assert.equal(track(c), c);
});

test('shows a quiet decaying note by the end of a single 100 ms microphone buffer', () => {
  const detect = createYinDetector();
  const track = createPitchTracker();
  const readings = [];
  const push = createPitchFrameBuffer((frame, rate) => {
    const pitch = detect(frame, rate);
    const midi = pitch ? frequencyToMidi(pitch.frequency) : null;
    const reading = track(pitch && midi !== null ? { ...pitch, midi } : null);
    readings.push(reading);
    return !reading && midi !== null && pitch.confidence >= 0.95;
  });
  const samples = Float32Array.from({ length: 36000 }, (_, index) =>
    0.001 * Math.exp(-index / 5800) * Math.sin(2 * Math.PI * 261.63 * index / RATE),
  );
  push(samples.subarray(0, 4800), RATE, 1);
  assert.ok(readings.length >= 2);
  assert.equal(readings[0], null);
  assert.equal(readings[1]?.midi, 60);
  push(samples.subarray(4800), RATE, 1);
  assert.equal(readings.at(-1), null);
});
