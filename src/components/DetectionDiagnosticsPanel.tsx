import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DiagnosticSnapshot } from '../audio/diagnostics';
import { midiToNote } from '../music/notes';
const db = (value: number) => Number.isFinite(value) && value > -239 ? `${value.toFixed(1)} dB` : '-inf dB';
const noteName = (midi: number) => {
  if (midi < 21 || midi > 108) return 'Out of range';
  const note = midiToNote(midi);
  return `${note.name}${note.octave}`;
};
export function DetectionDiagnosticsPanel({ data, listening, onRecalibrate }: {
  data: DiagnosticSnapshot | null; listening: boolean; onRecalibrate: () => void;
}) {
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>Detection diagnostics</Text>
      <Text style={styles.text}>Leave the room quiet briefly to calibrate. Calibration runs without delaying notes.</Text>
      <Pressable accessibilityRole="button" disabled={!listening} onPress={onRecalibrate}
        style={[styles.button, !listening && styles.disabled]}>
        <Text style={styles.text}>Recalibrate room</Text>
      </Pressable>
      {!data ? <Text style={styles.text}>{listening ? 'Waiting for measurements...' : 'Start listening to measure input.'}</Text> : <>
        <Text style={styles.text}>Input RMS: {db(data.rmsDb)}FS</Text>
        <Text style={styles.text}>Ambient floor estimate: {db(data.floorDb)}FS</Text>
        <Text style={styles.text}>Level above floor (SNR estimate): {db(data.snrDb)}</Text>
        <Text style={styles.text}>Spectral flatness: {data.flatness === null ? 'N/A (silence)' : data.flatness.toFixed(3)} (0 tonal, 1 noise; {data.flatnessWindowMs.toFixed(1)} ms window)</Text>
        <Text style={styles.text}>Clipped samples: {(data.clipping * 100).toFixed(2)}%</Text>
        <Text style={styles.text}>Gate activation / release: {db(data.activationDb)} / {db(data.releaseDb)}</Text>
        <Text style={styles.text}>Calibration: {data.calibration} ({Math.round(data.calibrationMs)} / 600 ms quiet evidence)</Text>
        <Text style={styles.text}>Decision: {data.gateReason}; selected spectral peaks: {data.peaks}</Text>
        <Text style={styles.text}>Displayed notes: {data.displayed.map(noteName).join(', ') || 'None'}</Text>
        <Text style={styles.text}>Frame processing: {data.processingMs.toFixed(2)} ms; average {data.averageMs.toFixed(2)}; peak {data.peakMs.toFixed(2)}</Text>
        <Text style={styles.text}>Queue wait: {data.queueMs.toFixed(2)} ms; analysis window: {data.frameMs.toFixed(1)} ms</Text>
        <Text style={styles.text}>Processing time excludes native capture, UI rendering and screen latency. Updates at most 5 times/sec.</Text>
        <Text accessibilityRole="header" style={styles.heading}>Candidate decisions</Text>
        <Text style={styles.text}>Confidence is a detector score, not a calibrated probability. Only ranked candidates are listed.</Text>
        {data.candidates.length === 0 && <Text style={styles.text}>No candidates reached note evaluation. {data.gateReason}.</Text>}
        {data.candidates.map((candidate, index) => (
          <View key={`${candidate.midi}-${index}`} style={styles.candidate}>
            <Text style={styles.text}>{noteName(candidate.midi)}: {candidate.accepted ? 'Accepted by detector' : 'Rejected'}; confidence {(candidate.confidence * 100).toFixed(1)}% / required {(candidate.threshold * 100).toFixed(1)}%</Text>
            <Text style={styles.text}>{candidate.reason}; harmonic peaks {candidate.harmonicSupport ?? 'N/A'}; period agreement {candidate.periodicity?.toFixed(2) ?? 'N/A'}; temporal coverage {candidate.coverage.toFixed(2)}</Text>
            {candidate.accepted && !data.displayed.includes(candidate.midi) && <Text style={styles.text}>Pending onset confirmation or note limit</Text>}
          </View>
        ))}
        <Text style={styles.text}>Displayed notes can briefly persist through rejection during the existing release hold. Voiced speech can resemble humming.</Text>
      </>}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: { backgroundColor: '#1B1726', borderColor: '#393045', borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  heading: { color: '#F6F2FF', fontSize: 17, fontWeight: '700' },
  text: { color: '#C1B8D0', fontSize: 14, flexShrink: 1 },
  button: { minHeight: 44, justifyContent: 'center', padding: 10, backgroundColor: '#312644', borderRadius: 10 },
  disabled: { opacity: 0.5 },
  candidate: { borderTopWidth: 1, borderColor: '#393045', paddingTop: 8, gap: 4 },
});
