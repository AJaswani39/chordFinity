const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createDetectionDiagnostics, spectralFlatness, adaptiveConfidence, tonalCoverage } = require('../src/audio/diagnostics.ts');
const { createNoiseGate } = require('../src/audio/noise.ts');
const { createSpectrum } = require('../src/audio/spectrum.ts');
const { createYinDetector } = require('../src/audio/pitch.ts');
const { createPolyphonicDetector } = require('../src/audio/polyphonic.ts');
const { RATE, roomFixture } = require('./room-fixtures.cjs');

test('flatness distinguishes broadband noise, pure tones, silence and DC', () => {
  const transform = createSpectrum(1024);
  let seed = 1;
  const noise = Float32Array.from({length:1024}, () => {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32 - 0.5;
  });
  const flat = spectralFlatness(transform(noise));
  const tonal = spectralFlatness(transform(roomFixture('quiet humming').subarray(0,1024)));
  assert.ok(flat > 0.3 && flat < 1);
  assert.ok(tonal < 0.01);
  assert.equal(spectralFlatness(transform(new Float32Array(1024))), null);
  assert.equal(spectralFlatness(transform(new Float32Array(1024).fill(0.2))), null);
});

test('automatic calibration completes from silence without blocking note onset', () => {
  const data = createDetectionDiagnostics();
  const gate = createNoiseGate('normal', data);
  for(let i=0;i<15;i++) { const state = gate.inspect(new Float32Array(3840), RATE); gate.observe(state.rms,false,40); }
  assert.equal(data.calibration, 'ready');
  assert.equal(data.calibrationMs, 600);
  const fresh = createDetectionDiagnostics();
  assert.ok(createYinDetector('normal', fresh)(roomFixture('quiet humming').subarray(0,3840), RATE));
  assert.equal(fresh.calibration, 'collecting');
});

test('calibration excludes accepted pitches and asks for quiet instead of learning the note', () => {
  const data = createDetectionDiagnostics();
  const gate = createNoiseGate('normal',data);
  const note = roomFixture('quiet humming').subarray(0,3840);
  const original = gate.inspect(note,RATE).floor;
  for(let i=0;i<80;i++) { const state = gate.inspect(note,RATE); gate.observe(state.rms,true,40); }
  assert.equal(data.calibration,'waiting for quiet');
  assert.equal(gate.inspect(note,RATE).floor, original);
  gate.reset();
  const state = gate.inspect(new Float32Array(3840),RATE); gate.observe(state.rms,false,40);
  assert.equal(data.calibration,'collecting');
});

test('per-note thresholds respond to noise, sensitivity and harmonic support', () => {
  assert.ok(adaptiveConfidence(3,0.4,0,'normal') > adaptiveConfidence(24,0,0,'normal'));
  assert.ok(adaptiveConfidence(6,0.1,0,'low') > adaptiveConfidence(6,0.1,0,'high'));
  assert.ok(adaptiveConfidence(6,0.1,2,'normal') < adaptiveConfidence(6,0.1,0,'normal'));
});

test('temporal coverage rejects a localized ringing tone while retaining sustained notes', () => {
  const sustained = roomFixture('quiet humming').subarray(0,8192);
  assert.ok(tonalCoverage(sustained,RATE,261.6256) > 0.8);
  const tap = sustained.map((sample,i) => sample * Math.exp(-i/180));
  assert.ok(tonalCoverage(tap,RATE,261.6256) < 0.12);
});

for(const mode of ['mono','poly']) {
  test(`${mode} diagnostics expose gate decisions, calibration, candidates and RMS`, () => {
    const data = createDetectionDiagnostics();
    const detect = mode === 'mono' ? createYinDetector('normal',data) : createPolyphonicDetector({},data);
    const length = mode === 'mono' ? 3840 : 8192;
    detect(new Float32Array(length),RATE);
    assert.equal(data.gateReason,'Below RMS gate');
    assert.equal(data.candidates.length,0);
    const note = roomFixture('quiet humming').subarray(0,length);
    detect(note,RATE);
    assert.ok(data.rmsDb < -50 && data.rmsDb > -70);
    assert.ok(Number.isFinite(data.floorDb));
    assert.ok(data.snrDb > 0);
    assert.ok(data.candidates.some(n => n.midi===60 && n.accepted && n.confidence >= n.threshold));
    // No UI consumer should retain this mutable array; validate per-frame clearing.
    detect(new Float32Array(length),RATE);
    assert.equal(data.candidates.length,0);
    if(mode==='poly') assert.equal(data.flatness,null);
  });
}

test('polyphonic decisions expose rejection reasons for a changing conversation proxy', () => {
  const data = createDetectionDiagnostics();
  const detect = createPolyphonicDetector({},data);
  const samples = roomFixture('conversation proxy');
  let rejected = 0;
  for(let i=0;i+8192<=samples.length;i+=2048) {
    detect(samples.subarray(i,i+8192),RATE);
    rejected += data.candidates.filter(n => !n.accepted && n.reason.length>0).length;
  }
  assert.ok(rejected>0);
});
