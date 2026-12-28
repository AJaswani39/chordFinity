import { ChordDiagnosticsPanel } from './src/components/ChordDiagnosticsPanel';
import { ChordPanel } from './src/components/ChordPanel';
import { chordLabel, recognizeChord } from './src/music/chords';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useLivePitch } from './src/audio/useLivePitch';
import { GrandStaff, type StaffNote } from './src/components/GrandStaff';
import { DetectionDiagnosticsPanel } from './src/components/DetectionDiagnosticsPanel';
import { NoteTestingPanel } from './src/components/NoteTestingPanel';
import { midiToNote, type Spelling } from './src/music/notes';

const MICROPHONE_STATUS = {
  idle: 'Not listening',
  permission: 'Requesting permission',
  starting: 'Starting',
  listening: 'Listening',
  stopping: 'Stopping',
};

export default function App() {
  const [notes, setNotes] = useState<StaffNote[]>([]);
  const [spellingOverride, setSpellingOverride] = useState<Spelling | null>(null);
  const spelling = spellingOverride ?? 'sharp';
  const microphone = useLivePitch();
  const {
    available, phase, mode, reading, polyphonicReadings,
    message, needsSettings,
  } = microphone;
  const isLive = phase === 'listening';
  const isPolyphonic = mode === 'polyphonic';
  const polyphonicNotes = useMemo(
    () => polyphonicReadings.map((note) => midiToNote(note.midi, spelling)),
    [polyphonicReadings, spelling],
  );
  const simulatedNotes = useMemo(
    () => spellingOverride
      ? notes.map((note) => ({ ...note, ...midiToNote(note.midi, spellingOverride) }))
      : notes,
    [notes, spellingOverride],
  );
  const liveNote = reading ? midiToNote(reading.midi, spelling) : null;
  const displayedReading = reading;
  const displayedNote = liveNote;
  const simulated = phase === 'idle' && simulatedNotes.length > 0;
  const liveStaffNotes = isPolyphonic ? polyphonicNotes : liveNote ? [liveNote] : [];
  const staffNotes = isLive ? liveStaffNotes : simulated ? simulatedNotes : [];
  const displayedChord = isLive ? microphone.chord : recognizeChord(staffNotes);
  const listeningButtonDisabled = !available || phase === 'permission' || phase === 'stopping';
  const listeningButtonLabel = phase === 'idle' ? 'Start Listening'
    : phase === 'permission' ? 'Requesting Permission…'
    : phase === 'stopping' ? 'Stopping…'
    : 'Stop Listening';

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <Text accessibilityRole="header" style={styles.brand}>
              chord<Text style={styles.accent}>Finity</Text>
            </Text>

            <View accessibilityLiveRegion="polite" style={styles.status}>
              <View style={[styles.statusDot, isLive && styles.activeDot]} />
              <Text style={styles.secondary}>
                Microphone · {available ? MICROPHONE_STATUS[phase] : 'Unavailable on this platform'}
              </Text>
            </View>

            <View style={styles.modeSelector}>
              {(['monophonic', 'polyphonic'] as const).map((choice) => (
                <Pressable
                  key={choice}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: mode === choice }}
                  disabled={phase !== 'idle'}
                  onPress={() => microphone.selectMode(choice)}
                  style={[styles.modeButton, mode === choice && styles.selectedMode]}
                >
                  <Text style={styles.buttonText}>{choice === 'monophonic' ? 'Monophonic' : 'Polyphonic'}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.secondary}>Microphone sensitivity · {microphone.sensitivity}</Text>
            <View style={styles.modeSelector}>
              {(['low', 'normal', 'high'] as const).map((choice) => (
                <Pressable key={choice} accessibilityRole="radio"
                  accessibilityLabel={`${choice} microphone sensitivity`}
                  accessibilityState={{ checked: microphone.sensitivity === choice, disabled: phase !== 'idle' }}
                  disabled={phase !== 'idle'} onPress={() => microphone.selectSensitivity(choice)}
                  style={[styles.modeButton, microphone.sensitivity === choice && styles.selectedMode,
                    phase !== 'idle' && styles.disabled]}>
                  <Text style={styles.buttonText}>{choice[0].toUpperCase() + choice.slice(1)}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.secondary}>Stop listening to change sensitivity. High helps quiet notes; Low rejects more background noise.</Text>

            <Pressable
              accessibilityRole="button"
              disabled={listeningButtonDisabled}
              onPress={phase === 'idle' ? microphone.start : microphone.stop}
              style={[styles.button, listeningButtonDisabled && styles.disabled]}
            >
              <Text style={styles.buttonText}>{listeningButtonLabel}</Text>
            </Pressable>

            <View style={styles.staffPanel}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={spelling === 'sharp' ? 'Switch to flats' : 'Switch to sharps'}
                onPress={() => setSpellingOverride((previous) => previous === 'flat' ? 'sharp' : 'flat')}
                style={styles.spellingButton}
              >
                <Text style={styles.secondary}>{spelling === 'sharp' ? 'Prefer sharps ♯' : 'Prefer flats ♭'}</Text>
              </Pressable>
              {simulated && <Text style={styles.secondary}>Simulated notes</Text>}
              <ChordPanel result={displayedChord} spelling={spelling} />
              <GrandStaff color="#ECE9F5" notes={staffNotes} />
            </View>

            {isPolyphonic ? (
              <View style={styles.notePanel}>
                <Text accessibilityLiveRegion="polite" style={styles.polyphonicNote}>
                  Chord Name: {chordLabel(displayedChord, spelling)}
                </Text>
                <Text style={styles.secondary}>Detected notes</Text>
                {polyphonicNotes.length === 0 ? (
                  <Text style={styles.secondary}>{isLive ? 'Waiting for clear notes' : '—'}</Text>
                ) : (
                  <View style={styles.noteList}>
                    {polyphonicNotes.map((note, index) => (
                      <View key={note.midi} style={styles.noteRow}>
                        <Text style={styles.polyphonicNote}>{note.name}{note.octave}</Text>
                        <Text style={styles.secondary}>{Math.round(polyphonicReadings[index].confidence * 100)}%</Text>
                      </View>
                    ))}
                  </View>
                )}

              </View>
            ) : (
              <View style={styles.notePanel}>
                <Text style={styles.secondary}>Detected note</Text>
                <Text style={styles.noteName}>{displayedNote ? `${displayedNote.name}${displayedNote.octave}` : '—'}</Text>
                <Text style={styles.secondary}>
                  Frequency · {displayedReading ? `${displayedReading.frequency.toFixed(2)} Hz` : '—'}
                </Text>
                <Text style={styles.secondary}>
                  Confidence · {displayedReading ? `${Math.round(displayedReading.confidence * 100)}%` : '—'}
                </Text>
                {isLive && !displayedReading && <Text style={styles.secondary}>Waiting for a clear note</Text>}

              </View>
            )}

            <Pressable accessibilityRole="button" accessibilityState={{ expanded: microphone.showDiagnostics }}
              onPress={microphone.toggleDiagnostics} style={styles.button}>
              <Text style={styles.buttonText}>{microphone.showDiagnostics ? 'Hide diagnostics' : 'Show diagnostics'}</Text>
            </Pressable>
            {microphone.showDiagnostics && <DetectionDiagnosticsPanel data={microphone.diagnostics}
              listening={isLive} onRecalibrate={microphone.recalibrate} />}

            {microphone.showDiagnostics && isPolyphonic && <ChordDiagnosticsPanel
              data={microphone.diagnostics?.chord ?? null} spelling={spelling} />}

            {message && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{message}</Text>}
            {needsSettings && (
              <Pressable accessibilityRole="button" onPress={microphone.openSettings} style={styles.button}>
                <Text style={styles.buttonText}>Open Settings</Text>
              </Pressable>
            )}
            {__DEV__ && <NoteTestingPanel notes={simulatedNotes} onChange={setNotes} disabled={phase !== 'idle'} />}
          </View>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#100E16' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 28 },
  content: { alignSelf: 'center', width: '100%', maxWidth: 640, gap: 16 },
  brand: { color: '#F6F2FF', fontSize: 38, fontWeight: '800', letterSpacing: -1.6 },
  accent: { color: '#BEA8FF' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#9689AC' },
  activeDot: { backgroundColor: '#91DBAD' },
  secondary: { color: '#C1B8D0', fontSize: 15, flexShrink: 1 },
  modeSelector: { flexDirection: 'row', gap: 8 },
  modeButton: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    padding: 8,
    borderRadius: 12,
    borderColor: '#393045',
    borderWidth: 1,
    backgroundColor: '#1B1726',
  },
  selectedMode: { backgroundColor: '#312644', borderColor: '#BEA8FF' },
  spellingButton: {
    alignSelf: 'flex-end',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#312644',
  },
  staffPanel: {
    backgroundColor: '#1B1726',
    borderColor: '#393045',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  notePanel: {
    alignItems: 'center',
    backgroundColor: '#1B1726',
    borderColor: '#393045',
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 4,
  },
  noteName: { color: '#F6F2FF', fontSize: 32 },
  noteList: { width: '100%', gap: 4 },
  noteRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  polyphonicNote: { color: '#F6F2FF', fontSize: 20 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#312644',
  },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#C6B8DA', fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
