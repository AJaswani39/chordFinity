/** Pitch-class recognition only: scores are ranking heuristics, never probabilities. */
export type ChordDefinition = { readonly id: string; readonly suffix: string; readonly intervals: readonly number[]; readonly optionalIntervals?: readonly number[] };
export const CHORD_DEFINITIONS: readonly ChordDefinition[] = [
  { id: 'major', suffix: '', intervals: [0,4,7] },
  { id: 'minor', suffix: 'm', intervals: [0,3,7] },
  { id: 'diminished', suffix: 'dim', intervals: [0,3,6] },
  { id: 'augmented', suffix: 'aug', intervals: [0,4,8] },
  { id: 'sus2', suffix: 'sus2', intervals: [0,2,7] },
  { id: 'sus4', suffix: 'sus4', intervals: [0,5,7] },
  { id: 'major6', suffix: '6', intervals: [0,4,7,9] },
  { id: 'minor6', suffix: 'm6', intervals: [0,3,7,9] },
  { id: 'dominant7', suffix: '7', intervals: [0,4,7,10] },
  { id: 'major7', suffix: 'maj7', intervals: [0,4,7,11] },
  { id: 'minor7', suffix: 'm7', intervals: [0,3,7,10] },
  { id: 'minorMajor7', suffix: 'm(maj7)', intervals: [0,3,7,11] },
  { id: 'halfDiminished7', suffix: 'm7♭5', intervals: [0,3,6,10] },
  { id: 'diminished7', suffix: 'dim7', intervals: [0,3,6,9] },
  { id: 'add9', suffix: 'add9', intervals: [0,2,4,7] },
  { id: 'minorAdd9', suffix: 'm(add9)', intervals: [0,2,3,7] },
  { id: 'dominant9', suffix: '9', intervals: [0,4,7,10,2], optionalIntervals: [7] },
  { id: 'major9', suffix: 'maj9', intervals: [0,4,7,11,2], optionalIntervals: [7] },
  { id: 'minor9', suffix: 'm9', intervals: [0,3,7,10,2], optionalIntervals: [7] },
  { id: 'dominant11', suffix: '11', intervals: [0,4,7,10,2,5], optionalIntervals: [7,2] },
  { id: 'major11', suffix: 'maj11', intervals: [0,4,7,11,2,5], optionalIntervals: [7,2] },
  { id: 'minor11', suffix: 'm11', intervals: [0,3,7,10,2,5], optionalIntervals: [7,2] },
  { id: 'dominant13', suffix: '13', intervals: [0,4,7,10,2,5,9], optionalIntervals: [7,2,5] },
  { id: 'major13', suffix: 'maj13', intervals: [0,4,7,11,2,5,9], optionalIntervals: [7,2,5] },
  { id: 'minor13', suffix: 'm13', intervals: [0,3,7,10,2,5,9], optionalIntervals: [7,2,5] },
];
export type ChordNote = { midi: number; confidence?: number };
export type Interpretation = {
  root: number; quality: string; suffix: string; tones: number[];
  missing: number[]; unexpected: number[]; exact: boolean; score: number; optionalOmissions: boolean;
  /** Index in the definition, or null for a non-chord bass. */
  inversion: number | null;
};
export type ChordResult = {
  kind: 'silence' | 'single' | 'interval' | 'chord' | 'unrecognized';
  notes: ChordNote[]; pitchClasses: number[]; bass: number | null;
  primary: Interpretation | null; alternatives: Interpretation[];
};
export type RankedChordCandidate = Interpretation & { rejection: string | null };
export type ChordAudit = { candidates: RankedChordCandidate[] };
const pc = (midi: number) => ((midi % 12) + 12) % 12;
export function recognizeChord(input: readonly ChordNote[], registry = CHORD_DEFINITIONS, audit?: ChordAudit): ChordResult {
  if (audit) audit.candidates = [];
  const notes = input.filter(n => Number.isInteger(n.midi) && n.midi >= 0 && n.midi <= 127 &&
    (n.confidence === undefined || (Number.isFinite(n.confidence) && n.confidence > 0)))
    .map(n => ({ midi: n.midi, confidence: Math.min(1, n.confidence ?? 1) })).sort((a,b) => a.midi-b.midi);
  const weights = new Map<number, number>();
  for (const n of notes) weights.set(pc(n.midi), Math.max(weights.get(pc(n.midi)) ?? 0, n.confidence));
  const pitchClasses = [...weights.keys()].sort((a,b) => a-b);
  const bass = notes[0]?.midi ?? null;
  const result: ChordResult = { kind: !notes.length ? 'silence' : pitchClasses.length === 1 ? 'single' :
    pitchClasses.length === 2 ? 'interval' : 'unrecognized', notes, pitchClasses, bass, primary: null, alternatives: [] };
  if (pitchClasses.length < 3) return result;
  const ranked: Interpretation[] = [];
  for (let root = 0; root < 12; root++) for (const definition of registry) {
    const tones = definition.intervals.map(i => pc(root+i));
    const missing = tones.filter(t => !weights.has(t));
    const unexpected = pitchClasses.filter(t => !tones.includes(t));
    const matched = tones.filter(t => weights.has(t));
    const extraWeight = unexpected.reduce((sum,t) => sum + weights.get(t)!, 0);
    const optionalTones = definition.optionalIntervals?.map(i => pc(root+i));
    const optionalMissing = optionalTones ? missing.filter(t => optionalTones.includes(t)) : [];
    // Require the root, defining third/seventh and highest extension.
    // Existing qualities retain their original missing-fifth policy and scoring.
    // Registry injection allows future richer definitions without React dependencies.
    const rejection = !weights.has(root) ? 'Root absent' : matched.length < 3 ? 'Fewer than three matching tones' :
      missing.some(t => optionalTones ? !optionalTones.includes(t) : t !== pc(root+7)) ? 'Missing required chord tone' :
      unexpected.length > 1 ? 'More than one unexpected pitch class' : extraWeight > 0.35 ? 'Unexpected-tone confidence exceeds 0.35' : null;
    if (rejection && !audit) continue;
    const exact = !missing.length && !unexpected.length;
    const score = matched.reduce((sum,t) => sum+weights.get(t)!,0) / (tones.length-optionalMissing.length) -
      (definition.optionalIntervals ? optionalMissing.length * 0.03 : missing.length * 0.15) - extraWeight * 0.8;
    const reason = rejection ?? (score < 0.55 ? 'Ranking score below 0.55' : null);
    if (reason && !audit) continue;
    const candidate = { root, quality: definition.id, suffix: definition.suffix, tones, missing, unexpected,
      exact, score, optionalOmissions: optionalMissing.length > 0 && optionalMissing.length === missing.length, inversion: bass === null || !tones.includes(pc(bass)) ? null : tones.indexOf(pc(bass)) };
    if (audit) audit.candidates.push({ ...candidate, rejection: reason });
    if (!reason) ranked.push(candidate);
  }
  const compare = (a: Interpretation, b: Interpretation) => Number(b.exact)-Number(a.exact) || b.score-a.score ||
    Number(b.root === pc(bass!))-Number(a.root === pc(bass!)) || a.root-b.root;
  if (audit) audit.candidates = audit.candidates.sort((a,b) =>
    Number(a.rejection !== null)-Number(b.rejection !== null) || compare(a,b)).slice(0,6);
  ranked.sort(compare);
  if (ranked.length) {
    result.kind = 'chord'; result.primary = ranked[0];
    result.alternatives = ranked.slice(1).filter(c => (c.exact === ranked[0].exact || c.optionalOmissions) && c.score >= ranked[0].score-0.12).slice(0,3);
  }
  return result;
}
const NAMES = { sharp: ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'],
  flat: ['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'] };
export function pitchClassName(midi: number, spelling: 'sharp' | 'flat' = 'sharp') { return NAMES[spelling][pc(midi)]; }
export function chordName(chord: Interpretation, bass: number | null, spelling: 'sharp' | 'flat' = 'sharp') {
  return pitchClassName(chord.root, spelling)+chord.suffix+
    (bass !== null && pc(bass) !== chord.root ? '/'+pitchClassName(bass, spelling) : '');
}
function identity(r: ChordResult) {
  return r.kind+':'+(r.primary ? r.primary.root+':'+r.primary.quality : r.pitchClasses.join(','))+':'+
    (r.bass === null ? '' : pc(r.bass));
}
/** Separate label debounce, driven by analysis time, with immediate silence clearing.
 * Two observations spanning 65 ms confirm a change; no timer or detector changes.
 */
export function createChordTracker() {
  let current = recognizeChord([]), pending = '', since = 0, observations = 0;
  return {
    reset() { current = recognizeChord([]); pending = ''; observations = 0; return current; },
    status(timeMs: number) {
      return pending ? `Confirming changed label: ${observations} observations, ${Math.max(0, timeMs-since).toFixed(1)} / 65 ms` : 'Settled';
    },
    update(next: ChordResult, timeMs: number): ChordResult {
      if (next.kind === 'silence') return this.reset();
      const key = identity(next);
      if (key === identity(current)) { pending = ''; observations = 0; current = next; return current; }
      if (pending !== key) { pending = key; since = timeMs; observations = 1; }
      else observations++;
      if (observations >= 2 && timeMs-since >= 65) { current = next; pending = ''; observations = 0; }
      return current;
    },
  };
}

/** Shared text for the polyphonic result row; never turn intervals into chord names. */
export function chordLabel(result: ChordResult, spelling: 'sharp' | 'flat' = 'sharp') {
  return result.primary ? chordName(result.primary, result.bass, spelling) : result.kind === 'silence' ? 'Listening...' :
    result.kind === 'single' ? 'Single note' : result.kind === 'interval' ? 'Interval' : 'Unrecognized chord';
}
