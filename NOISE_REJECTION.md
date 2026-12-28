# Noise rejection validation

Implemented adaptive DC-removed RMS noise estimation, separate activation/release thresholds, recent-energy and crest-factor transient rejection, Low/Normal/High sensitivity, monophonic two-half periodic agreement, and polyphonic confidence/harmonic support checks. Strong isolated spectral peaks remain eligible so pure humming and upper piano notes do not require audible overtones. Notes use the existing onset confirmation; the single-frame provisional note display has been removed. Dropped PCM/rate changes reset detector and tracker state.

No dependencies, native capture settings, PCM scheduling, analysis window sizes, hops, onset counts, release counts, or smoothing windows were increased. Sensitivity can be selected while stopped and lasts for the current app session. It adjusts detection thresholds, not hardware microphone gain.

## Reproducible comparison

Baseline: commit `9477f6f`. Run PowerShell:

```powershell
$env:NOISE_BASELINE = '9477f6f'
node --experimental-strip-types scripts/evaluate-noise.cjs
npm test
npx expo lint
npx tsc --noEmit
```

At 48 kHz, with 30 deterministic synthetic frames per category:

| Signal / measure | Baseline mono | Current mono | Baseline poly | Current poly |
| --- | ---: | ---: | ---: | ---: |
| Short resonant tap: frames with any candidate | 0/30 | 0/30 | 30/30 | 0/30 |
| Silence: frames with any candidate | 0/30 | 0/30 | 0/30 | 0/30 |
| Broadband ambience: frames with any candidate | 0/30 | 0/30 | 0/30 | 0/30 |
| Unvoiced speech proxy: frames with any candidate | 0/30 | 0/30 | 0/30 | 0/30 |
| Quiet hum: frames with a candidate | 30/30 | 30/30 | 30/30 | 30/30 |
| Quiet decaying piano: frames with a candidate | 30/30 | 30/30 | 30/30 | 30/30 |
| First confirmed piano, sample timeline | 58 ms | 58 ms | 213.3 ms | 213.3 ms |

These are detector candidate counts, not measured false displays from human recordings. The 30 tap frames repeat one deterministic decaying tap; they are not 30 distinct real-world taps. Additional streaming tests reject one tap at five different packet offsets in each mode. Quiet C4 fixtures have fundamental peak amplitude 0.0012 (approximately -61 dBFS for a sine). Existing tests also retain the 88-key mono sweep, poly chords, noisy notes, and 16-bit quiet PCM coverage. The new tests verify quiet notes after learned quiet ambience, adaptive recovery, pitch-freeze behavior and hysteresis.

First-confirmed times are ideal sample availability, not microphone-to-screen measurements. A native packet can delay delivery. The baseline UI could show an unconfirmed estimate sooner; the current UI waits for confirmation. Tests do not measure mobile CPU usage. One desktop run measured quiet-piano processing at 0.29 -> 0.38 ms/frame mono and 3.17 -> 3.40 ms/frame poly; those short-run timings include JIT effects and are not a device performance guarantee. Noise frames can skip expensive pitch analysis once the floor adapts.

## Trade-offs and remaining device validation

- Low sensitivity rejects more noise but can miss very quiet notes; High retains weaker notes at a greater risk of background tonal detections.
- Voiced speech can be periodic and harmonic like humming. Pitch evidence alone cannot reliably reject every spoken vowel while preserving humming. The automated speech fixture represents unvoiced speech only.
- Sustained pitched machinery can remain a valid candidate. The floor deliberately does not learn accepted pitched audio, so held notes and note tails are preserved.
- Very short staccato notes, weak voices in a chord, or notes close to a loud learned noise floor may be rejected. Recent-energy gating may cut off the end of a very fast decay.
- RMS floor tracking uses nominal hop durations (40 ms mono, 42.7 ms poly at 48 kHz); accelerated mono confirmation frames approximate the adaptation interval.
- No real microphone recordings or on-device UI/audio tests were available during this change. Android and iOS testing remains necessary: compare all three settings in both modes using room silence, fan/traffic noise, speaking (consonants and voiced vowels), finger/desk taps, quiet piano across registers, quiet humming, short staccato notes, and sustained decays. Check repeated attacks, release tails, octave stability, processing timing and capture interruptions. Start in Normal, then compare High for quiet sources and Low for noisy rooms.

Validation: all 50 tests passed; TypeScript typecheck and Expo lint passed. Node reports its existing experimental TypeScript/module warnings.
