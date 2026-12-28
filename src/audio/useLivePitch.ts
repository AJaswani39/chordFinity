import { recognizeChord } from '../music/chords';
import { createLiveChordPipeline, type LiveChordDiagnostics } from './liveChord';
import { requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import type { MicrophoneSensitivity } from './noise';
import { createDetectionDiagnostics, spectralFlatness, type DiagnosticSnapshot } from './diagnostics';
import { createSpectrum } from './spectrum';
import { frequencyToMidi } from '../music/notes';
import { createPcmWorkQueue, decodePcm16 } from './pcm';
import {
  createPitchFrameBuffer,
  createPitchTracker,
  createYinDetector,
  STRONG_PITCH_CONFIDENCE,
  type PitchReading,
} from './pitch';
import { createPolyphonicDetector, createPolyphonicTracker, createSpectralFrameBuffer, SPECTRAL_HOP } from './polyphonic';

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
  const [chord, setChord] = useState(() => recognizeChord([]));
  const [diagnostics, setDiagnostics] = useState<DiagnosticSnapshot | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const diagnosticsVisible = useRef(false);
  const recalibration = useRef(0);
  const queueDelay = useRef(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [sensitivity, setSensitivity] = useState<MicrophoneSensitivity>('normal');
  const [mode, setMode] = useState<DetectionMode>('monophonic');
  const [reading, setReading] = useState<PitchReading | null>(null);
  const [polyphonicReadings, setPolyphonicReadings] = useState(EMPTY_POLYPHONIC_READINGS);
  const [message, setMessage] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);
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
      const queuedAt = performance.now();
      pcmWork.enqueue((dropped) => {
        if (session.current !== current || current.cancelled) return;
        queueDelay.current = performance.now() - queuedAt;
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
    setChord(recognizeChord([]));
    setReading(null);
    setPolyphonicReadings(EMPTY_POLYPHONIC_READINGS);
    setDiagnostics(null);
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
      const telemetry = createDetectionDiagnostics();
      let lastDiagnosticAt = -Infinity;
      let chordDiagnostic: LiveChordDiagnostics | null = null;
      let processed = 0, totalMs = 0, peakMs = 0;
      // Only used for mono or gate-closed diagnostics; poly reuses its existing FFT.
      let diagnosticSpectrum: ReturnType<typeof createSpectrum> | null = null;
      const publish = (frame: Float32Array, rate: number, started: number, displayed: readonly PitchReading[]) => {
        const now = performance.now();
        const due = diagnosticsVisible.current && now - lastDiagnosticAt >= 200;
        const flatnessWindowMs = (telemetry.flatness === null ? 1024 : frame.length) / rate * 1000;
        if (due && telemetry.flatness === null) {
          diagnosticSpectrum ??= createSpectrum(1024);
          telemetry.flatness = spectralFlatness(diagnosticSpectrum(frame.subarray(frame.length - 1024)));
        }
        const elapsed = performance.now() - started;
        processed++;
        totalMs += elapsed;
        peakMs = Math.max(peakMs, elapsed);
        if (due) {
          lastDiagnosticAt = now;
          setDiagnostics({ ...telemetry, chord: chordDiagnostic, candidates: telemetry.candidates.map(c => ({ ...c })),
            processingMs: elapsed, averageMs: totalMs / processed, peakMs,
            queueMs: queueDelay.current, frameMs: frame.length / rate * 1000, flatnessWindowMs,
            displayed: displayed.map(n => n.midi) });
        }
      };
      const chordPipeline = createLiveChordPipeline(setChord);
      let epoch = recalibration.current;
      let previousRate = 0;
      if (mode === 'polyphonic') {
        let detect = createPolyphonicDetector({ sensitivity }, telemetry);
        let track = createPolyphonicTracker();
        let published: readonly PitchReading[] = EMPTY_POLYPHONIC_READINGS;
        const process = createSpectralFrameBuffer((frame, rate) => {
          const started = performance.now();
          const readings = track(detect(frame, rate));
          const chordSnapshot = chordPipeline.update(readings, SPECTRAL_HOP / rate * 1000,
            diagnosticsVisible.current && performance.now() - lastDiagnosticAt >= 200);
          if (chordSnapshot) chordDiagnostic = chordSnapshot;
          if (readings !== published) {
            published = readings;
            setPolyphonicReadings(readings);
          }
          publish(frame, rate, started, readings);
        });
        consume.current = (samples, rate, channels, discontinuity) => {
          const reset = !!discontinuity || !!(previousRate && previousRate !== rate) || epoch !== recalibration.current;
          if (reset) {
            chordPipeline.reset();
            chordDiagnostic = null;
            detect = createPolyphonicDetector({ sensitivity }, telemetry);
            track = createPolyphonicTracker();
            published = EMPTY_POLYPHONIC_READINGS;
            setPolyphonicReadings(EMPTY_POLYPHONIC_READINGS);
            setDiagnostics(null);
          }
          epoch = recalibration.current;
          previousRate = rate;
          process(samples, rate, channels, reset);
        };
      } else {
        let detect = createYinDetector(sensitivity, telemetry);
        let track = createPitchTracker();
        const process = createPitchFrameBuffer((frame, rate) => {
          const started = performance.now();
          const pitch = detect(frame, rate);
          const midi = pitch ? frequencyToMidi(pitch.frequency) : null;
          const candidate = pitch && midi !== null ? { ...pitch, midi } : null;
          const confirmed = track(candidate);
          setReading(confirmed);
          setChord(recognizeChord(confirmed ? [confirmed] : []));
          publish(frame, rate, started, confirmed ? [confirmed] : []);
          return candidate !== null && candidate.midi !== confirmed?.midi && candidate.confidence >= STRONG_PITCH_CONFIDENCE;
        });
        consume.current = (samples, rate, channels, discontinuity) => {
          const reset = !!discontinuity || !!(previousRate && previousRate !== rate) || epoch !== recalibration.current;
          if (reset) {
            chordPipeline.reset();
            chordDiagnostic = null;
            detect = createYinDetector(sensitivity, telemetry);
            track = createPitchTracker();
            setReading(null);
            setDiagnostics(null);
          }
          epoch = recalibration.current;
          previousRate = rate;
          process(samples, rate, channels, reset);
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
    available: !!stream, phase, mode, reading, polyphonicReadings, chord,
    message, needsSettings, sensitivity, diagnostics, showDiagnostics,
    toggleDiagnostics: () => {
      diagnosticsVisible.current = !diagnosticsVisible.current;
      setShowDiagnostics(diagnosticsVisible.current);
    },
    recalibrate: () => {
      recalibration.current++;
      setDiagnostics(null);
    },
    selectSensitivity: (next: MicrophoneSensitivity) => {
      if (!session.current) setSensitivity(next);
    },
    selectMode: (next: DetectionMode) => {
      if (!session.current) setMode(next);
    },
    start: () => start(false), stop: () => stop(), openSettings,
  };
}
