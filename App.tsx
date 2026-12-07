import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useLivePitch } from './src/audio/useLivePitch';
import { GrandStaff, type StaffNote } from './src/components/GrandStaff';
import { NoteTestingPanel } from './src/components/NoteTestingPanel';
import { midiToNote } from './src/music/notes';

const MICROPHONE_STATUS = {
  idle: 'Not listening',
  permission: 'Requesting permission',
  starting: 'Starting',
  listening: 'Listening',
  stopping: 'Stopping',
};

export default function App() {
  const [notes, setNotes] = useState<StaffNote[]>([]);
  const microphone = useLivePitch();
  const { available, phase, reading, provisional, message, needsSettings, signal } = microphone;
  const isLive = phase === 'listening';
  const liveNote = reading ? midiToNote(reading.midi) : null;
  const displayedReading = provisional ?? reading;
  const displayedNote = provisional ? midiToNote(provisional.midi) : liveNote;
  const simulated = phase === 'idle' && notes.length > 0;
  const staffNotes = isLive && liveNote ? [liveNote] : simulated ? notes : [];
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

            <Pressable
              accessibilityRole="button"
              disabled={listeningButtonDisabled}
              onPress={phase === 'idle' ? microphone.start : microphone.stop}
              style={[styles.button, listeningButtonDisabled && styles.disabled]}
            >
              <Text style={styles.buttonText}>{listeningButtonLabel}</Text>
            </Pressable>

            <View style={styles.staffPanel}>
              {simulated && <Text style={styles.secondary}>Simulated notes</Text>}
              <GrandStaff color="#ECE9F5" notes={staffNotes} />
            </View>

            <View style={styles.notePanel}>
              <Text style={styles.secondary}>{provisional ? 'Estimated note · Confirming…' : 'Detected note'}</Text>
              <Text style={styles.noteName}>{displayedNote ? `${displayedNote.name}${displayedNote.octave}` : '—'}</Text>
              <Text style={styles.secondary}>
                Frequency · {displayedReading ? `${displayedReading.frequency.toFixed(2)} Hz` : '—'}
              </Text>
              <Text style={styles.secondary}>
                Confidence · {displayedReading ? `${Math.round(displayedReading.confidence * 100)}%` : '—'}
              </Text>
              {isLive && !displayedReading && <Text style={styles.secondary}>Waiting for a clear note</Text>}
              {__DEV__ && isLive && (
                <Text style={styles.secondary}>
                  {signal
                    ? `Mic input · ${Number.isFinite(signal.level) ? `${Math.round(signal.level)} dBFS` : 'Silent'} · ${signal.rate} Hz sample rate · ${signal.candidate ? `Recent pitch candidate ${signal.candidate.frequency.toFixed(1)} Hz` : 'No pitch candidate'}`
                    : 'Waiting for microphone samples'}
                </Text>
              )}
            </View>

            {message && <Text accessibilityLiveRegion="polite" style={styles.secondary}>{message}</Text>}
            {needsSettings && (
              <Pressable accessibilityRole="button" onPress={microphone.openSettings} style={styles.button}>
                <Text style={styles.buttonText}>Open Settings</Text>
              </Pressable>
            )}
            {__DEV__ && <NoteTestingPanel notes={notes} onChange={setNotes} disabled={phase !== 'idle'} />}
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
