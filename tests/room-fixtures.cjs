const RATE = 48000;
const frequency = midi => 440 * 2 ** ((midi - 69) / 12);
const CASES = [
  { kind: 'silence', notes: [] },
  { kind: 'keyboard typing proxy', notes: [] },
  { kind: 'finger tapping proxy', notes: [] },
  { kind: 'conversation proxy', notes: [] },
  { kind: 'quiet humming', notes: [60] },
  { kind: 'pianissimo piano proxy', notes: [60] },
  { kind: 'sustained chord proxy', notes: [60, 64, 67] },
  { kind: 'pedal resonance proxy', notes: [48, 55, 60] },
];
function roomFixture(kind, seconds = 1.5, seed = 1) {
  const samples = new Float32Array(Math.round(RATE * seconds));
  let random = seed;
  for (let i = 0; i < samples.length; i++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const noise = random / 2 ** 32 * 2 - 1;
    const t = i / RATE;
    let value = 0;
    if (kind === 'keyboard typing proxy' || kind === 'finger tapping proxy') {
      const age = (t + seed * 0.003) % (kind === 'keyboard typing proxy' ? 0.13 : 0.29);
      const decay = kind === 'keyboard typing proxy' ? 0.007 : 0.023;
      value = 0.045 * Math.exp(-age / decay) * (Math.sin(2 * Math.PI * (320 + seed * 11) * t) + noise * 0.7);
    } else if (kind === 'conversation proxy') {
      // A voiced formant-like glide plus consonant noise; not a speech recording.
      const f0 = 130 + seed * 3;
      const phase = 2 * Math.PI * (f0 * t + 35 * t * t);
      value = 0.003 * Math.max(0, Math.sin(2 * Math.PI * 3.3 * t)) *
        (Math.sin(phase) + 0.7 * Math.sin(3 * phase) + 0.3 * Math.sin(7 * phase) + noise * 0.3);
    } else if (kind !== 'silence') {
      const notes = CASES.find(c => c.kind === kind).notes;
      for (const [voice, midi] of notes.entries()) {
        const f = frequency(midi);
        const amplitude = kind === 'quiet humming' || kind === 'pianissimo piano proxy' ? 0.0012 : 0.015;
        const decay = kind === 'pianissimo piano proxy' ? Math.exp(-t / 1.2) : kind === 'pedal resonance proxy' ? Math.exp(-t / 2.5) : 1;
        const phase = 2 * Math.PI * f * t + voice * 0.3;
        value += amplitude * decay * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase));
        if (kind === 'pedal resonance proxy') value += amplitude * 0.12 * decay * Math.sin(2 * Math.PI * f * 4.003 * t);
      }
      value += 0.000015 * noise;
    }
    samples[i] = value;
  }
  return samples;
}
module.exports = { RATE, CASES, roomFixture };
