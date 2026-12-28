const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createNoiseGate } = require('../src/audio/noise.ts');
const { createYinDetector, createPitchTracker, createPitchFrameBuffer } = require('../src/audio/pitch.ts');
const { createPolyphonicDetector, createPolyphonicTracker, createSpectralFrameBuffer, SPECTRAL_WINDOW } = require('../src/audio/polyphonic.ts');
const RATE = 48000;
const { fixture } = require('./noise-fixtures.cjs');

test('adaptive floor rises on room noise, falls after silence, and freezes for pitched input', () => {
  const gate = createNoiseGate();
  const room = fixture('ambient', 3840, 0.003);
  const initial = gate.inspect(room, RATE).activation;
  for (let i = 0; i < 100; i++) gate.observe(gate.inspect(room, RATE).rms, false, 40);
  const learned = gate.inspect(room, RATE).activation;
  assert.ok(learned > initial * 5);
  assert.equal(gate.inspect(room, RATE).allowed, false);
  for (let i = 0; i < 100; i++) gate.observe(0.1, true, 40);
  assert.equal(gate.inspect(room, RATE).activation, learned);
  for (let i = 0; i < 100; i++) gate.observe(0, false, 40);
  assert.ok(gate.inspect(room, RATE).activation < learned / 5);
  gate.reset();
  assert.equal(gate.inspect(room, RATE).activation, initial);
});

test('hysteresis holds a quiet tail that cannot activate a new note', () => {
  const gate = createNoiseGate();
  const tail = fixture('hum', 3840, 0.00027);
  assert.equal(gate.inspect(tail, RATE).allowed, false);
  gate.observe(0.001, true, 40);
  const state = gate.inspect(tail, RATE);
  assert.ok(state.release < state.activation);
  assert.equal(state.allowed, true);
});

for (const [mode, make, length] of [
  ['mono', createYinDetector, 3840],
  ['poly', createPolyphonicDetector, SPECTRAL_WINDOW],
]) {
  for (const kind of ['silence', 'ambient', 'unvoiced speech proxy', 'tap']) {
    test(`${mode} rejects ${kind} over 30 deterministic frames`, () => {
      const detect = make();
      for (let i = 0; i < 30; i++) {
        const result = detect(fixture(kind, length, 0.003, i + 1), RATE);
        assert.ok(Array.isArray(result) ? result.length === 0 : result === null);
      }
    });
  }
  for (const kind of ['hum', 'piano']) {
    test(`${mode} preserves quiet ${kind} after silence and learned quiet ambience`, () => {
      const detect = make();
      for (let i = 0; i < 60; i++) detect(fixture('ambient', length, 0.0001, i + 1), RATE);
      for (let i = 0; i < 30; i++) {
        const result = detect(fixture(kind, length, 0.0012), RATE);
        assert.ok(Array.isArray(result) ? result.some(n => n.midi === 60) : result && Math.abs(result.frequency - 261.6256) < 2);
      }
    });
  }
}

test('sensitivity changes activation in both modes without extending windows', () => {
  for (const [make, length] of [[createYinDetector, 3840], [createPolyphonicDetector, SPECTRAL_WINDOW]]) {
    const samples = fixture('hum', length, 0.00028);
    const high = make === createYinDetector ? make('high') : make({ sensitivity: 'high' });
    const low = make === createYinDetector ? make('low') : make({ sensitivity: 'low' });
    const accepted = high(samples, RATE);
    const rejected = low(samples, RATE);
    assert.ok(Array.isArray(accepted) ? accepted.length > 0 : accepted);
    assert.ok(Array.isArray(rejected) ? rejected.length === 0 : rejected === null);
  }
});


for (const mode of ['mono', 'poly']) {
  test(`${mode} rejects a single short resonant tap at packet offsets`, () => {
    for (const offset of [0, 1200, 4000, 7900, 10000]) {
      const detect = mode === 'mono' ? createYinDetector() : createPolyphonicDetector();
      const track = mode === 'mono' ? createPitchTracker() : createPolyphonicTracker();
      let displayed = 0;
      const push = (mode === 'mono' ? createPitchFrameBuffer : createSpectralFrameBuffer)((frame, rate) => {
        const raw = detect(frame, rate);
        const reading = mode === 'mono' ? track(raw ? { ...raw, midi: 60 } : null) : track(raw);
        if (mode === 'mono' ? reading !== null : reading.length > 0) displayed++;
        return mode === 'mono' && raw?.confidence >= 0.95;
      });
      const samples = new Float32Array(28800);
      samples.set(fixture('tap', 1000), offset);
      for (let i = 0; i < samples.length; i += 4800) push(samples.subarray(i, i + 4800), RATE, 1);
      assert.equal(displayed, 0, `Tap displayed at offset ${offset}`);
    }
  });
}
