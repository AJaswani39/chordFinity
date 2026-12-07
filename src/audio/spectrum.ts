/** Reusable real-input radix-2 FFT with a Hann window and 2× zero padding. */
export function createSpectrum(windowSize: number) {
  const size = windowSize * 2;
  const half = size / 2;
  const reverse = new Uint32Array(size);
  const cos = new Float32Array(half);
  const sin = new Float32Array(half);
  const taper = new Float32Array(windowSize);
  const real = new Float32Array(size);
  const imaginary = new Float32Array(size);
  const magnitudes = new Float32Array(half);

  for (let index = 1; index < size; index++) {
    reverse[index] = (reverse[index >> 1] >> 1) | ((index & 1) * half);
  }
  for (let index = 0; index < half; index++) {
    const phase = 2 * Math.PI * index / size;
    cos[index] = Math.cos(phase);
    sin[index] = -Math.sin(phase);
    taper[index] = 0.5 - 0.5 * Math.cos(2 * Math.PI * index / (windowSize - 1));
  }

  // Output is owned by the FFT and is overwritten on the next transform.
  return function transform(samples: Float32Array): Float32Array {
    real.fill(0);
    imaginary.fill(0);
    let mean = 0;
    for (let index = 0; index < windowSize; index++) mean += samples[index];
    mean /= windowSize;
    for (let index = 0; index < windowSize; index++) {
      real[reverse[index]] = (samples[index] - mean) * taper[index];
    }

    for (let span = 2; span <= size; span *= 2) {
      const midpoint = span / 2;
      const stride = size / span;
      for (let start = 0; start < size; start += span) {
        for (let offset = 0; offset < midpoint; offset++) {
          const left = start + offset;
          const right = left + midpoint;
          const twiddle = offset * stride;
          const x = real[right] * cos[twiddle] - imaginary[right] * sin[twiddle];
          const y = real[right] * sin[twiddle] + imaginary[right] * cos[twiddle];
          real[right] = real[left] - x;
          imaginary[right] = imaginary[left] - y;
          real[left] += x;
          imaginary[left] += y;
        }
      }
    }
    for (let bin = 0; bin < half; bin++) {
      const x = real[bin];
      const y = imaginary[bin];
      magnitudes[bin] = Math.sqrt(x * x + y * y);
    }
    return magnitudes;
  };
}
