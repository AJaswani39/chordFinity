import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  MAX_PIANO_MIDI,
  MIN_PIANO_MIDI,
  midiToNote,
  type PianoNote,
  type Spelling,
} from '../music/notes';
import { NOTE_PRESETS } from '../music/presets';

type NoteTestingPanelProps = {
  notes: readonly PianoNote[];
  onChange: (notes: PianoNote[]) => void;
  disabled?: boolean;
};

function PanelButton({ label, onPress, disabled = false }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

export function NoteTestingPanel({ notes, onChange, disabled = false }: NoteTestingPanelProps) {
  const [midi, setMidi] = useState(60);
  const [spelling, setSpelling] = useState<Spelling>('sharp');

  function stepNote(delta: number) {
    const next = midi + delta;
    setMidi(next);
    onChange([midiToNote(next, spelling)]);
  }

  function toggleSpelling() {
    const next = spelling === 'sharp' ? 'flat' : 'sharp';
    setSpelling(next);
    onChange(notes.map((note) => midiToNote(note.midi, next)));
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>Simulated notes</Text>
      <Text style={styles.label}>
        {disabled ? 'Stop listening to use simulated notes.' : 'Development only · Simulated input'}
      </Text>
      <View style={styles.buttons}>
        <PanelButton label="Previous note" onPress={() => stepNote(-1)} disabled={disabled || midi === MIN_PIANO_MIDI} />
        <PanelButton label="Next note" onPress={() => stepNote(1)} disabled={disabled || midi === MAX_PIANO_MIDI} />
        <PanelButton label={spelling === 'sharp' ? 'Prefer sharps ♯' : 'Prefer flats ♭'} onPress={toggleSpelling} disabled={disabled} />
        <PanelButton label="Clear notes" onPress={() => onChange([])} disabled={disabled || !notes.length} />
      </View>
      <Text accessibilityRole="header" style={styles.heading}>Presets</Text>
      <View style={styles.buttons}>
        {NOTE_PRESETS.map((preset) => (
          <PanelButton key={preset.label} label={preset.label} disabled={disabled} onPress={() => {
            setMidi(preset.notes[0].midi);
            onChange(preset.notes);
          }} />
        ))}
      </View>
      <View accessibilityLiveRegion="polite" style={styles.details}>
        {!notes.length && <Text style={styles.label}>No simulated notes</Text>}
        {notes.map(({ midi, name, octave, frequency }) => (
          <Text key={midi} style={styles.label}>
            MIDI {midi} · {name} · Octave {octave} · {frequency.toFixed(2)} Hz
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#1B1726', borderColor: '#393045', borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  heading: { color: '#F6F2FF', fontSize: 17, fontWeight: '700' },
  label: { color: '#E6DEF1', fontSize: 14 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { backgroundColor: '#312644', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  details: { gap: 4 },
});
