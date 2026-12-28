# Excessive sensitivity investigation

Baseline: `2c6aa48` (the previously pushed noise-rejection version). Results below use synthetic DSP fixtures, not microphone recordings or real speech/piano recordings.

## What the code and reproduction establish

- **Microphone gain:** `src/audio/useLivePitch.ts` configures mono 48 kHz int16 capture and queues PCM work. There is no application microphone gain adjustment. Gain and PCM scheduling were preserved. This rules out a newly applied app gain boost; it does **not** rule out device gain, automatic gain control, or environmental loudness. The panel now measures clipped samples as well as RMS to make those distinguishable on-device.
- **Noise gate:** `src/audio/noise.ts` gates on DC-removed RMS with hysteresis. A pitched spoken vowel can legitimately open this gate; amplitude cannot distinguish humming from conversation. Calibration starts from a conservative prior and previously had no explicit ready/waiting status. Initializing a gate is not proof of a measured room floor.
- **Spectral peak selection:** `src/audio/polyphonic.ts` uses a relative peak cutoff plus average spectral noise estimate, followed by harmonic ranking/subtraction. This passes narrow tonal peaks, including speech partials. The change preserves peak selection, while exposing peak counts, flatness and downstream note decisions.
- **Candidate acceptance:** at baseline, confidence is `strength / (strength + cutoff)`, with eligibility at 0.65 for harmonic-supported notes or 0.85 for isolated peaks. A dominant isolated peak can score about 0.96 even if it is not a desired musical input. Mono YIN likewise measures periodicity, not whether a person intended a note. Baseline streaming fixtures reproduce conversation-proxy false displays in both modes despite existing onset confirmation. These are confirmed acceptance/temporal-evidence limitations in the reproduction, not evidence of a particular user's microphone fault.

Current decision points: [noise gate and calibration](src/audio/noise.ts), [polyphonic acceptance](src/audio/polyphonic.ts), [mono acceptance](src/audio/pitch.ts), [adaptive threshold and temporal coverage](src/audio/diagnostics.ts), [capture and diagnostic publication](src/audio/useLivePitch.ts).

## Changes and diagnostic use

Tap **Show diagnostics** while listening in either mode. The panel displays input RMS in dBFS, estimated ambient floor, level above that floor (an approximate SNR, not a separated signal/noise measurement), power spectral flatness, clipping, activation/release thresholds, calibration progress, spectral peak count, candidate confidence versus its required threshold, harmonic support, periodic agreement/temporal coverage, accepted and rejected ranked candidates and reasons, displayed notes, processing average/peak/current time and PCM queue wait.

The detector owns mutable telemetry; UI snapshots copy bounded candidate lists at most five times per second. Detector acceptance is explicitly separated from onset confirmation and the existing release hold. A gate-blocked frame has no evaluated candidate notes; the panel states that rather than inventing rejected pitches. Lists are a latest-frame sample of ranked candidates, not a complete event log of every sub-threshold FFT bin. Brief decisions between panel refreshes can be missed. Scores are not calibrated probabilities.

Automatic room calibration gathers at least eight eligible unpitched, non-clipped, non-impulsive windows representing 600 ms of nominal hop evidence. It uses their lower RMS quintile to resist occasional typing/conversation, then continues ordinary noise-floor adaptation. Accepted notes are excluded so a held note is not learned as room noise. Continuous pitches produce **waiting for quiet** instead of completing an unreliable calibration. Calibration does not hold up note detection. Recalibrate is available while listening; PCM gaps and sample-rate changes also reset gate, tracker and calibration. The room floor is an estimate: rejected pitched material can still influence it, and calibration cannot infer intent.

Low/Normal/High sensitivity remains selectable while stopped. It changes gate thresholds and polyphonic confidence requirements, not hardware gain. Settings last for the current app session. Mono's confidence minimum adapts conservatively to estimated SNR; polyphonic per-note requirements depend on SNR, flatness, harmonic support and sensitivity. Pure tones remain eligible without overtones to preserve quiet humming and high piano notes.

New temporal coverage projects each candidate frequency within three sections of the **existing** analysis frame, using a short recurrence and decimated comparisons. Localized ringing or changing tones must have support throughout the window. There is no new look-ahead, longer smoothing, larger analysis window, changed hop, extra onset frame or release duration. Polyphonic flatness reuses the existing FFT. With the panel open, mono/gate-closed frames additionally use a 1024-sample diagnostic FFT at most five times/sec; the panel states its measurement window.

## Measurements

Run:

```powershell
$env:NOISE_BASELINE = '2c6aa48'
node --experimental-strip-types scripts/evaluate-room.cjs --ablations
npm test
npx expo lint
npx tsc --noEmit
```

[Raw results including counts, timings and ablations](reports/noise-room-results.json). [Fixture definitions](tests/room-fixtures.cjs). Five deterministic seeds per category, 1.5 seconds each, 48 kHz, fed through the existing PCM frame buffers and trackers in 100 ms packets. Typing/tapping are repeated decaying resonators with noise; conversation is a gated voiced glide plus harmonic/formant-like partials and consonant noise. Piano/chord/pedal cases are basic harmonic signal exercises with specified notes, decays and weak stretched resonances. None is a captured real-world sample.

False-positive rate means the percentage of analyzed post-startup frames displaying any note outside the fixture's expected set. For conversation the desired target set is empty, even though voiced speech has acoustic pitch. Missed-note rate is missing expected note-frame pairs / expected note-frame pairs. Both exclude the first 300 ms; initial confirmation is reported separately. Mono chord/resonance accuracy is outside mono's single-note contract, so those cases run only in poly mode. The denominator can differ slightly when accelerated onset hops occur; this is a frame-based rate, not false events/hour or a fixed-grid wall-time score.

| Mode | Synthetic fixture | False-positive rate: before -> after | Missed-note rate: before -> after |
| --- | --- | --- | --- |
| mono | silence | 0.00% -> 0.00% | N/A (no target notes) |
| mono | keyboard typing proxy | 0.00% -> 0.00% | N/A (no target notes) |
| mono | finger tapping proxy | 0.00% -> 0.00% | N/A (no target notes) |
| mono | conversation proxy | 54.27% -> 36.65% | N/A (no target notes) |
| mono | quiet humming | 0.00% -> 0.00% | 0.00% -> 0.00% |
| mono | pianissimo piano proxy | 0.00% -> 0.00% | 0.00% -> 0.00% |
| poly | silence | 0.00% -> 0.00% | N/A (no target notes) |
| poly | keyboard typing proxy | 0.00% -> 0.00% | N/A (no target notes) |
| poly | finger tapping proxy | 0.00% -> 0.00% | N/A (no target notes) |
| poly | conversation proxy | 43.57% -> 0.00% | N/A (no target notes) |
| poly | quiet humming | 0.00% -> 0.00% | 0.00% -> 0.00% |
| poly | pianissimo piano proxy | 0.00% -> 0.00% | 0.00% -> 0.00% |
| poly | sustained chord proxy | 0.00% -> 0.00% | 0.00% -> 0.00% |
| poly | pedal resonance proxy | 0.00% -> 0.00% | 0.00% -> 0.00% |

Silence, typing and tapping were already rejected in this suite; they show maintained behavior, not a newly measured improvement. Quiet-note amplitude is approximately -61 dBFS for a sine before additional harmonics/decay. This is not a comprehensive sensitivity/noise-level sweep.

### Latency and processing cost

First full correct-note confirmation is unchanged in all five quiet-note trials: **58 ms mono** and **213.3 ms poly** on the ideal sample timeline. Chord/pedal proxies also confirm at 213.3 ms in poly. These figures exclude native packet delivery, UI rendering and physical screen latency. At 100 ms capture packets, a sample-timeline confirmation may be delivered only with the next packet.

One desktop run with detector telemetry (excluding React rendering, PCM decoding and the panel's optional diagnostic FFT) measured:

| Case | Average processing before -> after | P95 before -> after |
| --- | --- | --- |
| mono, quiet humming | 0.132 -> 0.403 ms | 0.233 -> 0.629 ms |
| mono, pianissimo piano proxy | 0.109 -> 0.442 ms | 0.130 -> 0.655 ms |
| poly, quiet humming | 3.028 -> 3.375 ms | 4.372 -> 4.516 ms |
| poly, pianissimo piano proxy | 2.977 -> 3.102 ms | 4.048 -> 3.778 ms |
| poly, sustained chord proxy | 3.077 -> 3.388 ms | 5.051 -> 4.892 ms |
| poly, pedal resonance proxy | 3.071 -> 3.305 ms | 4.005 -> 4.431 ms |

These short runs include JIT/order/system-load effects and provide no mobile CPU guarantee. There is measurable extra analysis work; no claim of zero processing overhead. The panel's live processing timer includes its optional diagnostic FFT when performed, while explicitly excluding native capture and rendering.

### Ablation: what helped

With adaptive confidence disabled but temporal coverage kept, conversation-proxy rates remain **36.65% mono / 0% poly**. With temporal coverage disabled but adaptive confidence and calibration kept, they return to **54.27% mono / 43.57% poly**. Thus temporal support caused the observed improvement in this suite; adaptive confidence has **no independently demonstrated conversation-rate benefit** here. It remains a conservative per-note evidence adjustment, covered by unit tests, and needs a broader recorded corpus to establish an accuracy benefit. Existing harmonic subtraction and support tests continue passing.

## Trade-offs and remaining validation

Voiced speech is intrinsically ambiguous with humming: mono still falsely displays notes in 36.65% of the measured conversation-proxy frames. Sustained tonal machinery or steady vowels can still be accepted by either detector. A 0% rate on one synthetic proxy does not establish universal conversation rejection.

Temporal coverage may reject very short staccato attacks, rapid intentional pitch glides/vibrato, noisy weak chord voices, or fast-decaying notes. Low sensitivity can miss quiet notes; High admits more weak background tone. Shared piano partials and pedal resonances remain difficult, and there is no real pedal mechanism or instrument model in these fixtures. Room calibration can be inaccurate in continually changing noise and uses nominal hop durations, including an approximation during accelerated mono attacks.

**Real microphone tests remain outstanding for every requested category**, as do iOS/Android UI inspection and microphone-to-screen timing. Use the panel to compare normal room silence, typing near the phone, finger/desk tapping, live background conversation, soft humming, pianissimo piano across registers, held chords and real sustain pedal changes in both Normal and High sensitivity. Record clipping, floor/gate decisions, wrong displayed notes, missed intended notes and attack/release behavior. A labeled real recording corpus is required before reporting real-world false-positive or missed-note rates.

Validation: 72 automated tests passed; Expo lint and TypeScript typecheck passed. Node emits its experimental type-stripping/module warnings. No native capture configuration, dependencies, gain or smoothing durations changed. No build, OTA or deployment was performed.
