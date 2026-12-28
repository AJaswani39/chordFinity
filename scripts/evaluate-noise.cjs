// Run: node --experimental-strip-types scripts/evaluate-noise.cjs
// Baseline defaults to HEAD; set NOISE_BASELINE to an earlier commit after committing.
const { execFileSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { fixture } = require('../tests/noise-fixtures.cjs');
const temporary = mkdtempSync(join(tmpdir(), 'chordfinity-noise-'));
const baseline = process.env.NOISE_BASELINE || 'HEAD';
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
  const results = [];
  for (const [version, [mono, poly]] of Object.entries(versions)) {
    for (const [mode, make, length] of [['mono', mono.createYinDetector, 3840], ['poly', poly.createPolyphonicDetector, 8192]]) {
      for (const kind of ['silence', 'ambient', 'unvoiced speech proxy', 'tap', 'hum', 'piano']) {
        const detect = make();
        const frames = Array.from({ length: 30 }, (_, i) => fixture(kind, length, ['hum', 'piano'].includes(kind) ? 0.0012 : 0.003, i + 1));
        let accepted = 0;
        const start = performance.now();
        for (const frame of frames) {
          const result = detect(frame, 48000);
          if (Array.isArray(result) ? result.length > 0 : result !== null) accepted++;
        }
        results.push({ version, mode, fixture: kind, accepted, frames: frames.length,
          averageMs: +((performance.now() - start) / frames.length).toFixed(3) });
      }
      let firstConfirmedMs = null;
      const detect = make();
      const track = mode === 'mono' ? mono.createPitchTracker() : poly.createPolyphonicTracker();
      let end = mode === 'mono' ? 1920 : 8192;
      const push = (mode === 'mono' ? mono.createPitchFrameBuffer : poly.createSpectralFrameBuffer)((frame, rate) => {
        const result = detect(frame, rate);
        const reading = mode === 'mono' ? track(result ? { ...result, midi: 60 } : null) : track(result);
        const found = mode === 'mono' ? !!reading : reading.length > 0;
        if (found && firstConfirmedMs === null) firstConfirmedMs = end / rate * 1000;
        const fast = mode === 'mono' && !found && result && result.confidence >= 0.95;
        end += mode === 'mono' ? fast ? 864 : 1920 : 2048;
        return fast;
      });
      push(fixture('piano', 24000, 0.0012), 48000, 1);
      results.push({ version, mode, firstConfirmedMs });
    }
  }
  console.log(JSON.stringify({ baseline, results }, null, 2));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
