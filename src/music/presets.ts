import { midiToNote, type PianoNote, type Spelling } from './notes';

type PresetNote = number | readonly [midi: number, spelling: Spelling];

function preset(label: string, pitches: readonly PresetNote[]): {
  label: string;
  notes: PianoNote[];
} {
  return {
    label,
    notes: pitches.map((pitch) =>
      typeof pitch === 'number' ? midiToNote(pitch) : midiToNote(...pitch),
    ),
  };
}

export const NOTE_PRESETS = [
  preset('Middle C', [60]),
  preset('C major', [60, 64, 67]),
  preset('B-flat minor', [[46, 'flat'], [61, 'flat'], 65]),
  preset('B-flat minor 9', [[46, 'flat'], [61, 'flat'], 65, [68, 'flat'], 72]),
  preset('B-flat minor 11', [[46, 'flat'], [61, 'flat'], 65, [68, 'flat'], 72, [75, 'flat']]),
  preset('C dominant 7 sharp 9', [48, 64, 67, [70, 'flat'], 75]),
  preset('F major 7 sharp 11', [53, 57, 60, 64, 71]),
  preset('A0 and C8', [21, 108]),
];
