# chordFinity v0.5 — real-time chord recognition

Standalone TypeScript registry and recognizer: `src/music/chords.ts`. The original 16 qualities plus dominant, major and minor ninths, elevenths and thirteenths (25 definitions total) are evaluated at all 12 roots. Octave doublings use maximum confidence per pitch class rather than accumulating votes. Actual MIDI pitches remain intact; the lowest MIDI note supplies the bass, slash notation and inversion index. The existing grand staff receives exactly the same detected pitches as before.

Exact matches rank first, followed by confidence-weighted matched tones, missing-tone and unexpected-tone penalties. Equal interpretations prefer a detected bass root, then deterministic root order; bass never restricts the roots searched. Up to three close alternatives are returned. Exact matches remain first; an extended interpretation with only declared optional omissions can also appear as a close alternative to an exact simpler interpretation. Scores are heuristics, not probabilities. Original qualities allow a missing fifth with at least three supported tones and a detected root. Extended definitions declare optional tones: ninths allow the fifth to be absent, elevenths allow the fifth/ninth, and thirteenths allow the fifth/ninth/eleventh. The root, defining third/seventh and highest extension remain required for those definitions. Optional omissions are scored against the remaining voicing with a small per-omission penalty; original quality scoring is preserved. One weak extra pitch class (confidence <=0.35) can be tolerated and is disclosed. Strong extras and arbitrary clusters are rejected unless they form another supported chord. Single pitch classes (including octave pairs), intervals and silence have distinct result kinds.

The registry can be supplied to recognizeChord for future extensions. v0.6 rootless recognition needs a deliberate revision of the root-present eligibility policy; it is not enabled implicitly by adding definitions. No dependencies, network services or navigation changes were added.

## Label timing and preserved behavior

Only chord labels are debounced. Changes require at least two observations spanning 65 ms of existing analysis hops: normally 85.3 ms after the first changed observation at 48 kHz (two additional 42.7 ms hops). Brief phantom-note interpretations do not replace a stable label. Consistent rapid changes settle independently; changes shorter than this interval can be suppressed. Bass and alternatives belong to the stabilized interpretation and may briefly lag the staff. Silence clears immediately when the existing note tracker releases its notes; existing detector release hold still applies. Stop, recalibration, sample-rate changes and PCM discontinuities clear chord state. Mono reports single-note state directly.

The detector/tracker note cap increased from six to seven so complete thirteenths can reach recognition. Frame size, hop size, capture settings, noise rejection, sensitivity and staff rendering remain unchanged. The extra possible voice adds bounded detector work; mobile performance still needs measurement. Diagnostics processing time now includes chord recognition/publication, excluding rendering as before. Recognition runs locally on the existing PCM worker path; no extra audio window or look-ahead is used.

## Verification

`npm test`: 383 passing (311 chord recognition/integration tests plus 72 existing regressions). `npx expo lint` and `npx tsc --noEmit` both passed. New tests exercise every quality/key with every definition-tone bass and octave doublings, ambiguity, missing fifth, weak/strong extras, low confidence, invalid inputs, single notes, intervals, silence, rapid changes and a phantom frame.

Reproduce symbolic accuracy and desktop overhead with:

```sh
node --experimental-strip-types scripts/evaluate-chords.cjs
```

Raw results: `reports/chord-results.json`. 2,688 symbolic MIDI voicings, including all definition-tone bass positions with and without octave doublings: intended root/quality is primary in 1,968 cases (73.21%) and primary-or-alternative in 2,688 (100%). These are template coverage metrics, not end-to-end audio accuracy. C6/Am7, suspended pairs, augmented and diminished symmetric sets cannot be uniquely resolved from pitch classes. Alternative inclusion is the useful metric for those fixtures; this suite does not establish real-world false-positive rates.

A warmed desktop run of 10,000 recognize-and-track calls with the expanded registry averaged 0.317 ms, P95 0.572 ms, max 18.079 ms (an outlier). This excludes DSP, native capture, React updates and rendering. Mobile CPU cost, battery impact and microphone-to-label latency remain unmeasured. Node emits its experimental type-stripping warning.

## Limitations and real-device review

Recognition inherits detector errors, including speech pitches, missed weak tones and pedal resonances. Confidence is detector evidence rather than a calibrated probability. Enharmonic labels follow the existing sharp/flat preference, not key-aware theoretical spelling. Add9 means a pitch-class collection; register alone does not distinguish add2/add9. Registry interval order defines inversion index, including added tones. Incomplete/rootless clusters are intentionally conservative.

On iOS and Android, use Polyphonic/Normal to play all qualities across registers, inversions and doubled bass notes. Compare staff pitches, bass, slash labels and alternatives. Try C6/Am7 and diminished/augmented ambiguity; soft chord voices, dropped fifths, staccato changes, arpeggiated attacks, repeated rapid changes, pedal transitions and nearby conversation/typing. Verify transient extras do not flash labels, silence clears after the existing note release, and Stop/restart, recalibration and background interruption clear old labels. Repeat at Low/High sensitivity. Check small screens, large text, both spellings and diagnostics open/closed. Measure microphone-to-label timing and sustained-session CPU/battery on devices. Native UI and microphone testing remain outstanding.

## Changed files

- `src/music/chords.ts`: registry, recognition, naming and independent tracker.
- `src/components/ChordPanel.tsx`: prominent chord, alternatives, bass, tones and incomplete evidence.
- `src/audio/useLivePitch.ts`: consume confirmed notes and reset chord lifecycle.
- `App.tsx`: place chord panel above the unchanged staff, including simulated-note preview.
- `tests/chords.test.cjs`: recognition and stability coverage.
- `scripts/evaluate-chords.cjs`, `reports/chord-results.json`: reproducible symbolic metrics and desktop timings.
- `README.md`, `CHORD_RECOGNITION.md`: v0.5 usage and review report.

No commit, push, build, OTA or deployment performed.


## Live-label investigation (2026-12-27)

The suspected general failure was tested before changing recognition: 2 seconds of synthetic C-E-G PCM through the existing spectral buffer, detector, note tracker, recognizer and chord tracker produced `C` on 40 frames, following 3 startup frames with no label. A general failure to produce chord names was **not reproduced**. The reported observation was that the area below the staff showed detected notes. That is the intended separate note list; App mounts ChordPanel above GrandStaff. No device recording, screenshot or native UI inspection was supplied, so an on-device missing-panel fault remains unconfirmed. Layout discoverability is a plausible explanation, not a proven microphone-specific root cause.

A visible `Chord` caption now identifies the existing above-staff symbol. C major remains conventionally written `C`, with the accessible name `C major`. Recognition eligibility, confidence thresholds and debounce duration have not been relaxed.

### Traced path

1. `useLivePitch.ts`: Expo `onBuffer` validates int16 PCM and enqueues existing PCM work; `decodePcm16` normalizes samples.
2. Existing `createSpectralFrameBuffer` assembles the unchanged 8192-sample frames at a 2048-sample hop. `track(detect(frame, rate))` obtains confirmed MIDI readings.
3. `createLiveChordPipeline.update` receives those confirmed readings every analysis frame, even when the note tracker returns the same array reference. This is necessary for elapsed debounce evidence. It calls the same pure recognizeChord function, then the same createChordTracker.
4. `chords.ts` reduces MIDI modulo 12, takes maximum confidence per class and preserves pitches/bass. C-E-G maps to [0,4,7]. An exact triad at confidence 0.65 passes the existing 0.55 score floor. Strong unexpected notes, missing non-fifth tones and fewer than three unique classes still intentionally prevent a chord match.
5. The independent tracker confirms a consistent changed interpretation after 65 ms of hop evidence; a repeated input reference does not block it. Silence and reset clear it.
6. The pipeline publishes through `setChord`; the hook returns chord state. App passes live state to ChordPanel while phase is listening. The mounted Text renders the chord symbol above the staff. Staff rendering continues to use the original confirmed notes.

### Temporary diagnostic use

Choose Polyphonic, Start Listening, then Show diagnostics. Under the existing detector diagnostics, Temporary chord diagnostics samples confirmed MIDI notes, unique pitch classes, raw recognition, stabilized result, stabilization progress, and up to six ranked interpretations with rejection reasons and heuristic scores. Candidate ranking uses the same comparator as recognition. It includes rejected interpretations rather than inventing a chord when none is eligible. It reports fewer than three pitch classes explicitly and distinguishes raw acceptance from pending label confirmation.

Extra candidate collection/sorting runs only on diagnostic sample frames, at most five times per second. With diagnostics closed, there is no audit list or audit sorting. The existing capture, noise gate, detector, note tracker, frame/hop sizes and PCM queue are unchanged. The main processing timer includes chord work. No dependencies were added.

### Verification and scope

`tests/chord-live.test.cjs` drives actual App/useLivePitch functions with synthetic C-E-G int16 buffers through the actual PCM queue, decoder, detector, note tracker, recognizer, stabilizer and state setters. A small test-only hook host and mocked native/Expo adapters expand the actual JSX component tree. Assertions check the mounted C-major Text, its position above the staff, unmodified staff MIDI [60,64,67], raw and stabilized diagnostic values and label removal on silence. This is a headless integration test, not a native React renderer or device screenshot test. Additional checks cover repeated note-array references, exact triads at 0.65 confidence, rejected extras, reset and diagnostic/no-diagnostic equivalence in every key, including candidate ordering.

A warmed 5,000-call desktop C-E-G run measured recognize/track/publication at 0.136 ms average / 0.354 ms P95 with diagnostics closed, and 0.237 ms average / 0.459 ms P95 with audit collection on every call (more frequent than the UI's five-per-second limit). These timings exclude native capture, DSP, React rendering and mobile hardware. They do not establish on-device performance.

Additional files for this investigation: `src/audio/liveChord.ts`, `src/components/ChordDiagnosticsPanel.tsx`, `tests/chord-live.test.cjs`, `tests/helpers/chord-ui-harness.cjs`; related integration edits in App, useLivePitch, diagnostics types, chord engine and chord panel. All original detection regression tests remain in the suite.

For device confirmation, hold C-E-G in Polyphonic mode and inspect above the staff. Expect Chord / C. If absent, capture the Temporary chord diagnostics together with the detected notes and microphone status: a raw chord with pending stabilization differs from an interval, unrecognized cluster or no confirmed input. The native screen and microphone-specific cause remain outstanding until observed.

Investigation validation: all 272 tests passed; Expo lint, TypeScript typecheck and git diff whitespace checks passed. No commit, push or deployment performed.


## Requested polyphonic result row and extended harmonies

The Polyphonic Detected notes panel now includes `Chord Name: C` (or the recognized symbol) above its note list. It uses the same stabilized result and spelling as the above-staff panel. Silence, single-note, interval and unrecognized states use the shared chordLabel formatter. Existing alternatives, bass, chord tones, diagnostics and actual staff notes remain available.

Added symbols: 9 / maj9 / m9, 11 / maj11 / m11, and 13 / maj13 / m13. Definitions store pitch classes in tertian order for extension bass identification. Tests and evaluation construct each bass position by relative pitch-class distance, preserving actual octave doublings even for these non-sorted definitions. Full thirteenths require seven distinct classes, so the default detector/tracker cap is now seven. Omitted-tone voicings are disclosed; rootless voicings and altered extensions are still outside this change.

All 25 qualities are tested in all 12 keys and all definition-tone bass positions with doublings. Lean elevenths/thirteenths and missing required thirds, sevenths or top extensions are tested in every key. Synthetic int16 PCM tests verify C11 and full seven-note C13 through the actual detector, confirmation, recognition, stabilization and App result row in the headless native-adapter harness. These are not real piano recordings or native device UI tests.

Current checks: 383 tests passed, Expo lint and TypeScript typecheck passed, git diff whitespace checks passed. Expanded symbolic metrics are in reports/chord-results.json. Play full and lean 11ths/13ths on iOS/Android across registers, including pedal changes and doubled bass, and check seven-note CPU cost and room-noise behavior on devices before release. No commit, push or deployment performed.

## Outstanding real-device noise report

The user reports that live detection still reacts too readily to other noises even at Low sensitivity. This remains unresolved; passing synthetic fixtures do not establish adequate room-noise rejection on the device. This chord-recognition change does not alter sensitivity thresholds or claim to fix that report. Follow-up should capture confirmed notes, gate decisions and raw/stabilized chord diagnostics during the unwanted noises before adjusting acceptance criteria.
