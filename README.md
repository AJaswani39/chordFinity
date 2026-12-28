# chordFinity

chordFinity listens to a piano or other pitched sound and shows the detected notes on a grand staff in real time. It's an Expo SDK 58 app built with React Native and TypeScript. All audio processing runs on the device.

## Run the app

Use Node.js 22.14 or newer and an Expo Go build that supports SDK 58. Run these commands from the project directory.

```sh
npm ci
npx expo start
```

Scan the QR code in Expo Go on your Android phone. Live microphone capture is unavailable on web with the installed version of Expo Audio. If you use an existing standalone build from before the audio feature was added, rebuild it to include the native module and microphone permission.

## Detect notes

1. Pick **Monophonic** for a single piano note or humming. Pick **Polyphonic** for two to seven piano notes played together.
2. Tap **Start Listening**, grant microphone access when prompted, and play. Confirmed notes appear on the grand staff. In Polyphonic mode, **Chord Name:** appears in the Detected notes panel, including dominant, major and minor 9th, 11th and 13th chords.
3. Use **Prefer sharps / Prefer flats** above the staff to change how the notes are written. For example, C♯ becomes D♭ at the same pitch.
4. Tap **Stop Listening** to release the microphone. Stop first when switching detection modes.

The development-only **Simulated notes** panel includes individual notes and keyboard presets you can try without the microphone. The chord presets are labeled for testing. v0.5 recognizes chords locally above the staff, including inversions and alternative interpretations. See CHORD_RECOGNITION.md for validation and limitations.

## Development

```sh
npm test
npx tsc --noEmit
npx expo lint
```

- [`src/audio/useLivePitch.ts`](src/audio/useLivePitch.ts) handles microphone capture and shares the PCM stream between detection modes.
- [`src/audio/pitch.ts`](src/audio/pitch.ts) handles monophonic detection with YIN. [`src/audio/polyphonic.ts`](src/audio/polyphonic.ts) uses overlapping FFT windows, harmonic scoring, and overtone subtraction.
- [`src/music/notes.ts`](src/music/notes.ts) handles MIDI conversion, note spellings, frequencies, and staff positions for the 88 piano keys (A0–C8). [`src/components/GrandStaff.tsx`](src/components/GrandStaff.tsx) renders the notes.

Live monophonic detection has been tried in Android Expo Go. Polyphonic coverage currently comes from synthetic audio tests, including intervals, triads, sevenths, and a six-note voicing. Closely spaced bass notes and quiet notes that share overtones with louder notes can be harder to distinguish. The development readout shows polyphonic processing time per analysis frame. End-to-end latency and live polyphonic accuracy still need device testing.

## License

[MIT](LICENSE)
