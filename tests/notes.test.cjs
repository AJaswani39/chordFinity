const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getStaffPosition, midiToFrequency, midiToNote } = require('../src/music/notes.ts');

test('converts all 88 piano keys with the correct octave boundaries', () => {
  const pitchClasses = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  let octave = 0;
  for (let midi = 21; midi <= 108; midi++) {
    const name = pitchClasses[midi % pitchClasses.length];
    if (name === 'C') octave++;
    const note = midiToNote(midi);
    assert.equal(note.midi, midi);
    assert.equal(note.name, name);
    assert.equal(note.octave, octave);
  }
  for (const invalid of [20, 109, 60.5, NaN, Infinity]) {
    assert.throws(() => midiToNote(invalid), RangeError);
    assert.throws(() => midiToFrequency(invalid), RangeError);
  }
});

test('uses A4 = 440 Hz and equal temperament across the piano', () => {
  assert.equal(midiToFrequency(69), 440);
  assert.equal(midiToFrequency(57), 220);
  assert.equal(midiToFrequency(21), 27.5);
  assert.ok(Math.abs(midiToFrequency(60) - 261.625565) < 0.000001);
  assert.ok(Math.abs(midiToFrequency(108) - 4186.009045) < 0.000001);
});

test('enharmonic spellings share pitch but occupy different staff positions', () => {
  const sharp = midiToNote(61);
  const flat = midiToNote(61, 'flat');
  assert.equal(sharp.name, 'C♯');
  assert.equal(sharp.accidental, 'sharp');
  assert.equal(flat.name, 'D♭');
  assert.equal(flat.accidental, 'flat');
  assert.equal(sharp.frequency, flat.frequency);
  assert.equal(getStaffPosition(sharp).step, -2);
  assert.equal(getStaffPosition(flat).step, -1);
  assert.equal(midiToNote(60, 'flat').accidental, 'natural');
});

test('positions both staves, middle C and their adjacent spaces', () => {
  const position = (midi, clef) => getStaffPosition(midiToNote(midi), clef);
  assert.deepEqual(position(64), { clef: 'treble', step: 0, ledgerSteps: [] });
  assert.deepEqual(position(77), { clef: 'treble', step: 8, ledgerSteps: [] });
  assert.deepEqual(position(43), { clef: 'bass', step: 0, ledgerSteps: [] });
  assert.deepEqual(position(57), { clef: 'bass', step: 8, ledgerSteps: [] });
  assert.deepEqual(position(59), { clef: 'bass', step: 9, ledgerSteps: [] });
  assert.deepEqual(position(60), { clef: 'treble', step: -2, ledgerSteps: [-2] });
  assert.deepEqual(position(60, 'bass'), { clef: 'bass', step: 10, ledgerSteps: [10] });
  assert.deepEqual(position(62), { clef: 'treble', step: -1, ledgerSteps: [] });
});

test('draws the required ledger lines for A0 and C8', () => {
  assert.deepEqual(getStaffPosition(midiToNote(21)), {
    clef: 'bass', step: -13, ledgerSteps: [-2, -4, -6, -8, -10, -12],
  });
  assert.deepEqual(getStaffPosition(midiToNote(108)), {
    clef: 'treble', step: 26, ledgerSteps: [10, 12, 14, 16, 18, 20, 22, 24, 26],
  });
});
