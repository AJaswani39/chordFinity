import { StyleSheet, Text, View } from 'react-native';
import { chordName, type ChordResult } from '../music/chords';
import type { LiveChordDiagnostics } from '../audio/liveChord';
import type { Spelling } from '../music/notes';

export function ChordDiagnosticsPanel({ data, spelling }: { data: LiveChordDiagnostics | null; spelling: Spelling }) {
  const describe = (result: ChordResult) => result.primary ? `${chordName(result.primary, result.bass, spelling)} (${result.primary.quality}, ${result.primary.exact ? 'exact' : 'incomplete'})` : result.kind;
  return <View style={styles.panel}>
    <Text style={styles.heading}>Temporary chord diagnostics</Text>
    <Text style={styles.text}>The main chord label is above the staff. Latest frame sample, at most 5 updates/sec.</Text>
    {!data ? <Text style={styles.text}>Waiting for polyphonic audio frames.</Text> : <>
      <Text style={styles.text}>Confirmed MIDI notes · {data.midis.join(', ') || 'none'}</Text>
      <Text style={styles.text}>Unique pitch classes · {data.pitchClasses.join(', ') || 'none'}</Text>
      <Text style={styles.text}>Raw recognition · {describe(data.raw)}</Text>
      <Text style={styles.text}>Stabilized result · {describe(data.stabilized)}</Text>
      <Text style={styles.text}>Recognition / rejection · {data.reason}</Text>
      <Text style={styles.text}>Stabilization · {data.stabilization}</Text>
      <Text style={styles.heading}>Ranked candidates · heuristic scores</Text>
      {data.candidates.length === 0 && <Text style={styles.text}>No candidates evaluated (fewer than three pitch classes).</Text>}
      {data.candidates.map(c => <Text key={`${c.root}:${c.quality}`} style={styles.text}>
        {chordName(c, data.raw.bass, spelling)} · {c.quality} · {c.score.toFixed(3)} · {c.rejection ?? 'eligible'}
      </Text>)}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { padding: 14, gap: 6, backgroundColor: '#1B1726', borderRadius: 14 },
  heading: { color: '#F6F2FF', fontSize: 16, fontWeight: '600' },
  text: { color: '#C1B8D0', fontSize: 14 },
});
