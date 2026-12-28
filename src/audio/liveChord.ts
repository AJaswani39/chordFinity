import { createChordTracker, recognizeChord, type ChordAudit, type ChordNote, type ChordResult, type RankedChordCandidate } from '../music/chords.ts';

export type LiveChordDiagnostics = {
  midis: number[]; pitchClasses: number[]; raw: ChordResult; stabilized: ChordResult;
  candidates: RankedChordCandidate[]; reason: string; stabilization: string;
};
/** Shared by native frame consumption and the recognition-to-UI regression test. */
export function createLiveChordPipeline(publish: (result: ChordResult) => void) {
  const tracker = createChordTracker();
  let timeMs = 0;
  return {
    reset() { timeMs = 0; publish(tracker.reset()); },
    update(notes: readonly ChordNote[], hopMs: number, diagnostic = false): LiveChordDiagnostics | null {
      timeMs += hopMs;
      const audit: ChordAudit | undefined = diagnostic ? { candidates: [] } : undefined;
      const raw = recognizeChord(notes, undefined, audit);
      const stabilized = tracker.update(raw, timeMs);
      publish(stabilized);
      if (!audit) return null;
      const reason = raw.primary ? 'Accepted by recognition' : raw.kind === 'silence' ? 'No confirmed MIDI notes' :
        raw.kind === 'single' || raw.kind === 'interval' ? 'Fewer than three unique pitch classes' :
        `No eligible chord; highest ranked candidate: ${audit.candidates[0]?.rejection ?? 'none'}`;
      return { midis: notes.map(n => n.midi), pitchClasses: raw.pitchClasses,
        raw, stabilized, candidates: audit.candidates, reason, stabilization: tracker.status(timeMs) };
    },
  };
}
