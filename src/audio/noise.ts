export type MicrophoneSensitivity = 'low' | 'normal' | 'high';

export const SENSITIVITY = {
  low: { floor: 10 ** (-62 / 20), activate: 3.2, release: 1.7 },
  normal: { floor: 10 ** (-72 / 20), activate: 2, release: 1.3 },
  high: { floor: 10 ** (-78 / 20), activate: 1.45, release: 1.1 },
} as const;

// Runs on existing windows: no extra buffers, timers or look-ahead.
export function createNoiseGate(sensitivity: MicrophoneSensitivity = 'normal') {
  const config = SENSITIVITY[sensitivity];
  let floor = config.floor / config.activate;
  let open = false;
  return {
    inspect(samples: Float32Array, rate: number) {
      let mean = 0;
      for (const sample of samples) mean += sample;
      mean /= samples.length;
      let energy = 0;
      let recentEnergy = 0;
      let peak = 0;
      const recentStart = Math.max(0, samples.length - Math.ceil(rate * 0.02));
      for (let i = 0; i < samples.length; i++) {
        const value = samples[i] - mean;
        energy += value * value;
        if (i >= recentStart) recentEnergy += value * value;
        peak = Math.max(peak, Math.abs(value));
      }
      const rms = Math.sqrt(energy / samples.length);
      const recent = Math.sqrt(recentEnergy / (samples.length - recentStart));
      const activation = Math.max(config.floor, floor * config.activate);
      const release = Math.max(config.floor * 0.65, floor * config.release);
      // A click has large crest factor or has already died in the recent window.
      const sustained = recent >= rms * 0.22 && peak <= rms * 12;
      const allowed = Number.isFinite(rms) && rms >= (open ? release : activation) && sustained;
      return { rms, allowed, activation, release };
    },
    observe(rms: number, pitched: boolean, elapsedMs: number) {
      open = pitched;
      // Never learn a sustained musical note as room noise. Limit attack contamination.
      if (!pitched && Number.isFinite(rms)) {
        const target = Math.max(config.floor / config.activate, rms);
        const tau = target < floor ? 180 : 700;
        const weight = 1 - Math.exp(-Math.max(0, elapsedMs) / tau);
        floor += (Math.min(target, floor * 4) - floor) * weight;
      }
    },
    reset() {
      floor = config.floor / config.activate;
      open = false;
    },
  };
}

// Check periodic agreement in two independent halves, not just one loud attack.
export function periodicAgreement(samples: Float32Array, rate: number, frequency: number) {
  const lag = Math.round(rate / frequency);
  const half = Math.floor(samples.length / 2);
  let minimum = 1;
  for (const start of [0, half]) {
    const end = Math.min(start + half, samples.length) - lag;
    if (end - start < lag / 2) continue; // Bass needs the full existing window.
    let cross = 0, left = 0, right = 0;
    for (let i = start; i < end; i++) {
      cross += samples[i] * samples[i + lag];
      left += samples[i] ** 2;
      right += samples[i + lag] ** 2;
    }
    minimum = Math.min(minimum, cross / Math.sqrt(left * right || 1));
  }
  return minimum;
}
