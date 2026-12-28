import { requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import type { MicrophoneSensitivity } from './noise';
import { frequencyToMidi } from '../music/notes';
import { createPcmWorkQueue, decodePcm16 } from './pcm';
import {
  createPitchFrameBuffer,
  createPitchTracker,
  createYinDetector,
  STRONG_PITCH_CONFIDENCE,
  type PitchReading,
} from './pitch';
import { createPolyphonicDetector, createPolyphonicTracker, createSpectralFrameBuffer } from './polyphonic';

type Phase = 'idle' | 'permission' | 'starting' | 'listening' | 'stopping';
type DetectionMode = 'monophonic' | 'polyphonic';
const EMPTY_POLYPHONIC_READINGS: readonly PitchReading[] = [];
type Session = {
  phase: Exclude<Phase, 'idle' | 'stopping'>;
  cancelled: boolean;
  recovering: boolean;
  receivedPcm: boolean;
  receivedInvalidBuffer: boolean;
};

export function useLivePitch() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [sensitivity, setSensitivity] = useState<MicrophoneSensitivity>('normal');
  const [mode, setMode] = useState<DetectionMode>('monophonic');
  const [reading, setReading] = useState<PitchReading | null>(null);
  const [polyphonicReadings, setPolyphonicReadings] = useState(EMPTY_POLYPHONIC_READINGS);
  const [polyphonicTiming, setPolyphonicTiming] = useState<{ average: number; peak: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [signal, setSignal] = useState<{ rate: number; level: number; candidate: PitchReading | null } | null>(null);
  const session = useRef<Session | null>(null);
  const mounted = useRef(false);
  const lastBufferAt = useRef(0);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pcmWork] = useState(createPcmWorkQueue);
  const consume = useRef<ReturnType<typeof createPitchFrameBuffer> | null>(null);
  const { stream } = useAudioStream({
    channels: 1,
    encoding: 'int16',
    sampleRate: 48000,
    onBuffer: ({ data, sampleRate, channels }) => {
      const current = session.current;
      const process = consume.current;
      if (!current || current.cancelled || !process) return;
      if (!(data instanceof ArrayBuffer) || !data.byteLength ||
        !Number.isFinite(sampleRate) || sampleRate < 1 || !Number.isInteger(channels) ||
        channels < 1 || data.byteLength % (2 * channels) !== 0) {
        current.receivedInvalidBuffer = true;
        return;
      }
      current.receivedPcm = true;
      lastBufferAt.current = Date.now();
      pcmWork.enqueue((dropped) => {
        if (session.current !== current || current.cancelled) return;
        const samples = decodePcm16(data);
        if (samples) process(samples, sampleRate, channels, dropped);
      });
    },
  });

  const stop = useCallback((afterStop?: () => void) => {
    const current = session.current;
    if (!current) return;
    current.cancelled = true;
    pcmWork.cancel();
    consume.current = null;
    setReading(null);
    setPolyphonicReadings(EMPTY_POLYPHONIC_READINGS);
    setPolyphonicTiming(null);
    setSignal(null);
    setPhase('stopping');
    // An outstanding permission/start request performs its own cleanup when it settles.
    if (current.phase !== 'listening' || stopTimer.current !== undefined) return;
    stopTimer.current = setTimeout(() => {
      stopTimer.current = undefined;
      if (!mounted.current || session.current !== current) return;
      try {
        stream.stop();
      } catch {
        session.current = null;
        setPhase('idle');
        setMessage('Could not release the microphone. Reload the app before trying again.');
        return;
      }
      session.current = null;
      setPhase('idle');
      afterStop?.();
    }, 32);
  }, [pcmWork, stream]);

  useEffect(() => {
    mounted.current = true;
    // Fast Refresh can preserve the native stream and React state after running cleanup.
    // Finish the cancelled session so the next Start Listening press opens a fresh stream.
    if (session.current?.cancelled) stop();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'background' && session.current?.phase !== 'permission') stop();
    });
    const status = stream?.addListener('audioStreamStatus', ({ isStreaming }) => {
      if (!isStreaming && session.current?.phase === 'listening' && !stream.isStreaming) {
        stop();
        setMessage('Microphone capture was interrupted.');
      }
    });
    return () => {
      mounted.current = false;
      appState.remove();
      status?.remove();
      pcmWork.cancel();
      if (stopTimer.current !== undefined) clearTimeout(stopTimer.current);
      stopTimer.current = undefined;
      consume.current = null;
      if (session.current) session.current.cancelled = true;
      // useAudioStream also releases its native shared object on unmount.
    };
  }, [pcmWork, stop, stream]);

  const start = useCallback(async (recovering: boolean) => {
    if (!stream || session.current) return;
    const current: Session = {
      phase: 'permission',
      cancelled: false,
      recovering,
      receivedPcm: false,
      receivedInvalidBuffer: false,
    };
    session.current = current;
    setMessage(recovering ? 'Restarting microphone capture…' : null);
    setNeedsSettings(false);

    try {
      if (!recovering) {
        setPhase('permission');
        const permission = await requestRecordingPermissionsAsync();
        if (current.cancelled) return;
        if (!permission.granted) {
          setNeedsSettings(!permission.canAskAgain);
          setMessage(permission.canAskAgain
            ? 'Microphone permission was denied. Tap Start Listening to try again.'
            : 'Enable microphone access in Settings to listen for notes.');
          return;
        }
      }
      if (AppState.currentState === 'background') {
        setMessage('Return to the app and tap Start Listening again.');
        return;
      }

      current.phase = 'starting';
      setPhase('starting');
      await stream.start();
      if (current.cancelled || !mounted.current) return;
      if (!stream.isStreaming) {
        setMessage('Microphone capture stopped before it was ready.');
        return;
      }

      lastBufferAt.current = Date.now();
      if (mode === 'polyphonic') {
        let detect = createPolyphonicDetector({ sensitivity });
        let track = createPolyphonicTracker();
        let published: readonly PitchReading[] = EMPTY_POLYPHONIC_READINGS;
        let lastTimingAt = 0;
        let processed = 0;
        let totalMs = 0;
        let peakMs = 0;

        const process = createSpectralFrameBuffer((frame, rate) => {
          const started = __DEV__ ? performance.now() : 0;
          const readings = track(detect(frame, rate));
          if (__DEV__) {
            const elapsed = performance.now() - started;
            processed++;
            totalMs += elapsed;
            peakMs = Math.max(peakMs, elapsed);
            if (lastBufferAt.current - lastTimingAt >= 500) {
              lastTimingAt = lastBufferAt.current;
              setPolyphonicTiming({ average: totalMs / processed, peak: peakMs });
            }
          }
          if (readings !== published) {
            published = readings;
            setPolyphonicReadings(readings);
          }
        });
        let previousRate = 0;
        consume.current = (samples, rate, channels, discontinuity) => {
          if (discontinuity || (previousRate && previousRate !== rate)) {
            detect = createPolyphonicDetector({ sensitivity });
            track = createPolyphonicTracker();
          }
          previousRate = rate;
          process(samples, rate, channels, discontinuity);
        };
      } else {
        let detect = createYinDetector(sensitivity);
        let track = createPitchTracker();
        let lastDiagnosticAt = 0;
        let lastCandidateAt = 0;
        let lastCandidate: PitchReading | null = null;
        const process = createPitchFrameBuffer((frame, rate) => {
          const pitch = detect(frame, rate);
          const midi = pitch ? frequencyToMidi(pitch.frequency) : null;
          const candidate = pitch && midi !== null ? { ...pitch, midi } : null;
          const confirmed = track(candidate);
          setReading(confirmed);
          const uncertain = candidate !== null && candidate.midi !== confirmed?.midi;
          const strongCandidate = uncertain && candidate.confidence >= STRONG_PITCH_CONFIDENCE;
          if (__DEV__ && candidate) {
            lastCandidate = candidate;
            lastCandidateAt = lastBufferAt.current;
          }
          if (__DEV__ && lastBufferAt.current - lastDiagnosticAt >= 200) {
            lastDiagnosticAt = lastBufferAt.current;
            let energy = 0;
            for (const sample of frame) energy += sample * sample;
            const rms = Math.sqrt(energy / frame.length);
            setSignal({
              rate,
              level: 20 * Math.log10(rms),
              candidate: lastBufferAt.current - lastCandidateAt < 400 ? lastCandidate : null,
            });
          }
          return strongCandidate;
        });
        let previousRate = 0;
        consume.current = (samples, rate, channels, discontinuity) => {
          if (discontinuity || (previousRate && previousRate !== rate)) {
            detect = createYinDetector(sensitivity);
            track = createPitchTracker();
            lastCandidate = null;
          }
          previousRate = rate;
          process(samples, rate, channels, discontinuity);
        };
      }
      current.phase = 'listening';
      setMessage(null);
      setPhase('listening');
    } catch {
      if (!current.cancelled) setMessage('Could not start microphone capture. Try again.');
    } finally {
      if (current.phase !== 'listening') {
        if (current.phase === 'starting' && mounted.current) stream.stop();
        if (session.current === current) session.current = null;
        if (mounted.current) setPhase('idle');
      }
    }
  }, [mode, sensitivity, stream]);

  useEffect(() => {
    if (phase !== 'listening') return;
    const timer = setInterval(() => {
      const current = session.current;
      if (current?.phase !== 'listening' || current.cancelled || Date.now() - lastBufferAt.current <= 2000) return;
      if (!current.recovering && !current.receivedInvalidBuffer && AppState.currentState === 'active') {
        stop(() => {
          if (AppState.currentState === 'active') void start(true);
        });
        return;
      }
      stop();
      setMessage(current.receivedPcm
        ? 'Microphone audio stopped again. Tap Start Listening to retry.'
        : current.receivedInvalidBuffer
          ? 'Microphone returned invalid PCM audio. Tap Start Listening to retry.'
          : 'Microphone opened, but no audio buffers arrived. Tap Start Listening to retry.');
    }, 500);
    return () => clearInterval(timer);
  }, [phase, start, stop]);

  async function openSettings() {
    try {
      await Linking.openSettings();
    } catch {
      if (mounted.current) setMessage('Open system Settings and enable microphone access.');
    }
  }

  return {
    available: !!stream, phase, mode, reading, polyphonicReadings, polyphonicTiming,
    message, needsSettings, signal, sensitivity,
    selectSensitivity: (next: MicrophoneSensitivity) => {
      if (!session.current) setSensitivity(next);
    },
    selectMode: (next: DetectionMode) => {
      if (!session.current) setMode(next);
    },
    start: () => start(false), stop: () => stop(), openSettings,
  };
}
