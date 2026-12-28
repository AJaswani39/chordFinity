const RATE = 48000;
function fixture(kind, length, amplitude = 0.001, seed = 23) {
  return Float32Array.from({ length }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = (seed / 2 ** 32 * 2 - 1);
    const phase = 2 * Math.PI * 261.6256 * i / RATE;
    if (kind === 'silence') return 0;
    if (kind === 'ambient') return amplitude * noise;
    if (kind === 'unvoiced speech proxy') return amplitude * noise * (0.5 + 0.5 * Math.sin(i / 900));
    if (kind === 'tap') return i < RATE * 0.008 ? 0.3 * Math.exp(-i / 90) * Math.sin(phase) : 0;
    if (kind === 'hum') return amplitude * (Math.sin(phase) + 0.15 * Math.sin(2 * phase));
    return amplitude * Math.exp(-i / RATE / 0.6) * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase));
  });
}

module.exports = { fixture };
