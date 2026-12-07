/** Decode Expo Audio's signed, little-endian PCM into normalized samples. */
export function decodePcm16(data: ArrayBuffer): Float32Array | null {
  if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength % 2 !== 0) {
    return null;
  }

  const bytes = new DataView(data);
  const samples = new Float32Array(data.byteLength / 2);
  for (let index = 0; index < samples.length; index++) {
    samples[index] = bytes.getInt16(index * 2, true) / 32768;
  }
  return samples;
}

type PcmWork = (droppedPreviousBuffer: boolean) => void;

export function createPcmWorkQueue() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: PcmWork | undefined;
  let dropped = false;

  return {
    enqueue(work: PcmWork) {
      dropped ||= pending !== undefined;
      pending = work;
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        const run = pending;
        const hadDrop = dropped;
        timer = undefined;
        pending = undefined;
        dropped = false;
        run?.(hadDrop);
      }, 0);
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pending = undefined;
      dropped = false;
    },
  };
}
