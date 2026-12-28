// node --experimental-strip-types scripts/evaluate-room.cjs
const { execFileSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { RATE, CASES, roomFixture } = require('../tests/room-fixtures.cjs');
const temporary = mkdtempSync(join(tmpdir(), 'chordfinity-room-'));
const baseline = process.env.NOISE_BASELINE || '2c6aa48';
try {
  for (const file of ['audio/pitch.ts', 'audio/polyphonic.ts', 'audio/spectrum.ts', 'audio/noise.ts', 'audio/diagnostics.ts', 'music/notes.ts']) {
    mkdirSync(join(temporary, file, '..'), { recursive: true });
    try {
      writeFileSync(join(temporary, file), execFileSync('git', ['show', `${baseline}:src/${file}`], { stdio: 'pipe' }));
    } catch (error) {
      if (!['audio/noise.ts', 'audio/diagnostics.ts'].includes(file)) throw error;
    }
  }
  const versions = {
    baseline: [require(join(temporary, 'audio/pitch.ts')), require(join(temporary, 'audio/polyphonic.ts'))],
    current: [require('../src/audio/pitch.ts'), require('../src/audio/polyphonic.ts')],
  };
  if (process.argv.includes('--ablations')) {
    for (const variant of ['without-adaptive-thresholds', 'without-temporal-coverage']) {
      const directory = join(temporary, variant);
      for (const file of ['audio/pitch.ts', 'audio/polyphonic.ts', 'audio/spectrum.ts', 'audio/noise.ts', 'audio/diagnostics.ts', 'music/notes.ts']) {
        let source = readFileSync(join(__dirname, '../src', file), 'utf8');
        if (variant === 'without-adaptive-thresholds' && file === 'audio/polyphonic.ts') {
          source = source.replace('adaptiveConfidence(snrDb, flatness, harmonics, config.sensitivity)', '(harmonics > 0 ? 0.65 : 0.85)');
        }
        if (variant === 'without-adaptive-thresholds' && file === 'audio/pitch.ts') {
          source = source.replace('0.74 + Math.max(0, (12 - state.snrDb) / 12) * 0.06', '0.74');
        }
        if (variant === 'without-temporal-coverage') source = source.replaceAll('coverage < 0.12', 'false');
        mkdirSync(join(directory, file, '..'), { recursive: true });
        writeFileSync(join(directory, file), source);
      }
      versions[variant] = [require(join(directory, 'audio/pitch.ts')), require(join(directory, 'audio/polyphonic.ts'))];
    }
  }
  const { createDetectionDiagnostics } = require('../src/audio/diagnostics.ts');
  const rows = [];
  for (const [version, [mono, poly]] of Object.entries(versions)) {
    for (const mode of ['mono', 'poly']) for (const spec of CASES) {
      // Mono chord behavior is outside its contract; only evaluate single-note cases there.
      if (mode === 'mono' && spec.notes.length > 1) continue;
      let total = 0, falseFrames = 0, wrongNotes = 0, missingNotes = 0, expectedNotes = 0;
      const first = [], times = [];
      const rejectionReasons = {};
      for (let seed = 1; seed <= 5; seed++) {
        const telemetry = version === 'baseline' ? undefined : createDetectionDiagnostics();
        const detect = mode === 'mono' ? mono.createYinDetector('normal', telemetry) : poly.createPolyphonicDetector({}, telemetry);
        const track = mode === 'mono' ? mono.createPitchTracker() : poly.createPolyphonicTracker();
        let end = mode === 'mono' ? 1920 : 8192;
        let firstMs = null;
        const push = (mode === 'mono' ? mono.createPitchFrameBuffer : poly.createSpectralFrameBuffer)((frame, rate) => {
          const started = performance.now();
          const raw = detect(frame, rate);
          const midi = raw ? Math.round(69 + 12 * Math.log2(raw.frequency / 440)) : null;
          const tracked = mode === 'mono' ? track(raw ? { ...raw, midi } : null) : track(raw);
          times.push(performance.now() - started);
          if (telemetry) {
            for (const candidate of telemetry.candidates) if (!candidate.accepted) {
              rejectionReasons[candidate.reason] = (rejectionReasons[candidate.reason] || 0) + 1;
            }
          }
          const notes = mode === 'mono' ? tracked ? [tracked.midi] : [] : tracked.map(n => n.midi);
          if (firstMs === null && spec.notes.length && spec.notes.every(n => notes.includes(n))) firstMs = end / rate * 1000;
          // Exclude the first 300 ms from steady-state FP/FN counts, report startup separately.
          if (end / rate >= 0.3) {
            total++;
            const wrong = notes.filter(n => !spec.notes.includes(n)).length;
            wrongNotes += wrong;
            if (wrong) falseFrames++;
            expectedNotes += spec.notes.length;
            missingNotes += spec.notes.filter(n => !notes.includes(n)).length;
          }
          const fast = mode === 'mono' && raw && raw.confidence >= 0.95 && raw.frequency && tracked?.midi !== midi;
          end += mode === 'mono' ? fast ? 864 : 1920 : 2048;
          return fast;
        });
        const samples = roomFixture(spec.kind, 1.5, seed);
        for (let i = 0; i < samples.length; i += 4800) push(samples.subarray(i, i + 4800), RATE, 1);
        first.push(firstMs);
      }
      times.sort((a,b) => a-b);
      rows.push({ version, mode, fixture: spec.kind, rejectionReasons, frames: total, falseFrames, wrongNotes,
        falsePositivePercent: +(falseFrames / total * 100).toFixed(2), expectedNotes, missingNotes,
        missedNotePercent: expectedNotes ? +(missingNotes / expectedNotes * 100).toFixed(2) : null,
        firstConfirmedMs: first, averageProcessingMs: +(times.reduce((a,b) => a+b, 0) / times.length).toFixed(3),
        p95ProcessingMs: +times[Math.floor(times.length * 0.95)].toFixed(3) });
    }
  }
  console.log(JSON.stringify({ baseline, rate: RATE, secondsPerTrial: 1.5, seeds: 5, rows }, null, 2));
} finally { rmSync(temporary, { recursive: true, force: true }); }
