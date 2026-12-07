export const MIN_PIANO_MIDI = 21;
export const MAX_PIANO_MIDI = 108;

export type Spelling = 'sharp' | 'flat';
export type Accidental = Spelling | 'natural';
export type Clef = 'treble' | 'bass';
type NoteLetter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
type NoteName = `${NoteLetter}${'' | '♯' | '♭'}`;

export type PianoNote = {
  midi: number;
  name: NoteName;
  letter: NoteLetter;
  octave: number;
  accidental: Accidental;
  frequency: number;
};

const NAMES = {
  sharp: ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'],
  flat: ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'],
} as const;
const LETTERS = 'CDEFGAB';

function assertPianoMidi(midi: number) {
  if (!Number.isInteger(midi) || midi < MIN_PIANO_MIDI || midi > MAX_PIANO_MIDI) {
    throw new RangeError('Piano MIDI numbers must be integers from 21 to 108.');
  }
}

export function midiToFrequency(midi: number): number {
  assertPianoMidi(midi);
  return 440 * 2 ** ((midi - 69) / 12);
}

export function frequencyToMidi(frequency: number): number | null {
  if (!Number.isFinite(frequency) || frequency <= 0) return null;
  const midi = Math.round(69 + 12 * Math.log2(frequency / 440));
  return midi >= MIN_PIANO_MIDI && midi <= MAX_PIANO_MIDI ? midi : null;
}

export function midiToNote(midi: number, spelling: Spelling = 'sharp'): PianoNote {
  const frequency = midiToFrequency(midi);
  const name = NAMES[spelling][midi % 12];
  const accidental = name.endsWith('♯') ? 'sharp' : name.endsWith('♭') ? 'flat' : 'natural';

  return {
    midi,
    name,
    letter: name[0] as NoteLetter,
    octave: Math.floor(midi / 12) - 1,
    accidental,
    frequency,
  };
}

function diatonicIndex(letter: NoteLetter, octave: number): number {
  return octave * 7 + LETTERS.indexOf(letter);
}

export function getStaffPosition(
  { letter, octave }: Pick<PianoNote, 'letter' | 'octave'>,
  clef?: Clef,
): { clef: Clef; step: number; ledgerSteps: number[] } {
  const pitch = diatonicIndex(letter, octave);
  const staff = clef ?? (pitch >= diatonicIndex('C', 4) ? 'treble' : 'bass');
  const bottom = staff === 'treble' ? diatonicIndex('E', 4) : diatonicIndex('G', 2);
  const step = pitch - bottom;
  const ledgerSteps: number[] = [];

  // The five staff lines are at steps 0, 2, 4, 6 and 8.
  for (let ledger = -2; ledger >= step; ledger -= 2) ledgerSteps.push(ledger);
  for (let ledger = 10; ledger <= step; ledger += 2) ledgerSteps.push(ledger);

  return { clef: staff, step, ledgerSteps };
}
