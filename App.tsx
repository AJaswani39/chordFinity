import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { GrandStaff, type StaffNote } from './src/components/GrandStaff';
import { NoteTestingPanel } from './src/components/NoteTestingPanel';

export default function App() {
  const [notes, setNotes] = useState<StaffNote[]>([]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <Text accessibilityRole="header" style={styles.brand}>
              chord<Text style={styles.accent}>Finity</Text>
            </Text>

            <View style={styles.status}>
              <View style={styles.statusDot} />
              <Text style={styles.secondary}>Microphone · Not listening</Text>
            </View>

            <View style={styles.staffPanel}>
              <GrandStaff color="#ECE9F5" notes={notes} />
            </View>

            <View style={styles.chordPanel}>
              <Text style={styles.secondary}>Detected chord</Text>
              <Text accessibilityLabel="No chord detected" style={styles.placeholder}>—</Text>
            </View>

            <Pressable accessibilityRole="button" disabled style={styles.button}>
              <Text style={styles.buttonText}>Start Listening</Text>
            </Pressable>
            {__DEV__ && <NoteTestingPanel notes={notes} onChange={setNotes} />}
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
  secondary: { color: '#C1B8D0', fontSize: 15, flexShrink: 1 },
  staffPanel: {
    backgroundColor: '#1B1726',
    borderColor: '#393045',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chordPanel: {
    alignItems: 'center',
    backgroundColor: '#1B1726',
    borderColor: '#393045',
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
  },
  placeholder: { color: '#F6F2FF', fontSize: 32 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#312644',
  },
  buttonText: { color: '#C6B8DA', fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
