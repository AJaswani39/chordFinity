import { StyleSheet, Text, View } from 'react-native';
import { chordLabel, chordName, pitchClassName, type ChordResult } from '../music/chords';
import type { Spelling } from '../music/notes';

export function ChordPanel({ result, spelling }: { result: ChordResult; spelling: Spelling }) {
  const { primary, bass } = result;
  const title = chordLabel(result, spelling);
  return <View style={styles.panel} accessibilityLiveRegion="polite">
    <Text style={styles.detail}>Chord</Text>
    <Text accessibilityLabel={primary?.quality === 'major' ? `${title} major` : title} style={styles.title}>{title}</Text>
    {primary && !primary.exact && <Text style={styles.detail}>{primary.optionalOmissions ? 'Voicing omits optional tones' : 'Incomplete / uncertain match'}</Text>}
    {result.alternatives.length > 0 && <Text style={styles.detail}>Also: {result.alternatives.map(c => chordName(c, bass, spelling)).join(' · ')}</Text>}
    {bass !== null && <Text style={styles.detail}>Bass · {pitchClassName(bass, spelling)}{Math.floor(bass / 12)-1}</Text>}
    {primary && <Text style={styles.detail}>Chord tones · {primary.tones.map(t => pitchClassName(t, spelling)).join(' · ')}</Text>}
    {primary && <Text style={styles.detail}>{primary.inversion === 0 ? 'Root position' : primary.inversion === null ? 'Non-chord bass' :
      primary.inversion < 4 ? `${['', 'First', 'Second', 'Third'][primary.inversion]} inversion` : `${['Ninth', 'Eleventh', 'Thirteenth'][primary.inversion-4] ?? 'Upper tone'} in bass`}</Text>}
    {primary && primary.missing.length > 0 && <Text style={styles.detail}>Missing · {primary.missing.map(t => pitchClassName(t, spelling)).join(' · ')}</Text>}
    {primary && primary.unexpected.length > 0 && <Text style={styles.detail}>Extra · {primary.unexpected.map(t => pitchClassName(t, spelling)).join(' · ')}</Text>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { alignItems: 'center', gap: 6, paddingVertical: 12 },
  title: { color: '#F6F2FF', fontSize: 32, fontWeight: '700', textAlign: 'center' },
  detail: { color: '#C1B8D0', fontSize: 15, textAlign: 'center' },
});
