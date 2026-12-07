import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path } from 'react-native-svg';

import { getStaffPosition, type Accidental, type Clef, type PianoNote } from '../music/notes';

export type StaffNote = PianoNote & {
  clef?: Clef;
  showNatural?: boolean;
};

type GrandStaffProps = {
  color?: string;
  notes?: readonly StaffNote[];
};

const STAFF_LEFT = 28;
const LINE_SPACING = 10;
const STAFF_LINE_OFFSETS = [0, 10, 20, 30, 40];
// Four line spaces outside each staff and seven between them reserve room for ledger lines.
const TREBLE_TOP = 40;
const BASS_TOP = TREBLE_TOP + 11 * LINE_SPACING;
const BASS_BOTTOM = BASS_TOP + 4 * LINE_SPACING;
const HEIGHT = BASS_BOTTOM + 40;
const STEP_HEIGHT = LINE_SPACING / 2;
const CLEF_RIGHT = 76;
const HEAD_COLUMN_WIDTH = 13;
const ACCIDENTAL_COLUMN_WIDTH = 13;
const LEDGER_HALF_WIDTH = 10;
const ACCIDENTAL_PATHS: Record<Accidental, string> = {
  sharp: 'M-2 -9 V8 M2 -10 V7 M-5 -2 L5 -5 M-5 4 L5 1',
  flat: 'M-2 -10 V7 C7 3 5 -4 -2 1',
  natural: 'M-3 -9 V3 L3 0 M3 9 V-3 L-3 0',
};

function findColumn(rows: number[], y: number, spacing: number): number {
  const free = rows.findIndex((previousY) => y - previousY >= spacing);
  const column = free < 0 ? rows.length : free;
  rows[column] = y;
  return column;
}

export function GrandStaff({ color = '#ECE9F5', notes = [] }: GrandStaffProps) {
  const [width, setWidth] = useState(0);
  const headRows: number[] = [];
  const accidentalRows: number[] = [];
  const positions = notes.map((note) => {
    const { clef, step, ledgerSteps } = getStaffPosition(note, note.clef);
    const bottom = clef === 'treble' ? TREBLE_TOP + 4 * LINE_SPACING : BASS_BOTTOM;
    return {
      note,
      y: bottom - step * STEP_HEIGHT,
      ledgerYs: ledgerSteps.map((ledgerStep) => bottom - ledgerStep * STEP_HEIGHT),
    };
  }).sort((a, b) => a.y - b.y);
  const placedNotes = positions.map(({ note, y, ledgerYs }) => ({
    note,
    y,
    ledgerYs,
    headColumn: findColumn(headRows, y, 2 * STEP_HEIGHT),
    accidentalColumn: note.accidental !== 'natural' || note.showNatural
      ? findColumn(accidentalRows, y, 22)
      : null,
  }));
  const left = CLEF_RIGHT + LEDGER_HALF_WIDTH + accidentalRows.length * ACCIDENTAL_COLUMN_WIDTH;
  const right = Math.max(0, headRows.length - 1) * HEAD_COLUMN_WIDTH + LEDGER_HALF_WIDTH + 4;
  const staffWidth = Math.max(width, left + right);
  const noteStart = Math.max(left, (staffWidth + CLEF_RIGHT - right) / 2);
  const top = Math.min(0, ...positions.map(({ y }) => y - 14));
  const bottom = Math.max(HEIGHT, ...positions.map(({ y }) => y + 14));
  const staffHeight = bottom - top;
  const label = notes.length
    ? `Grand staff, ${notes.map(({ name, octave }) => `${name}${octave}`).join(', ')}`
    : 'Grand staff with treble and bass clefs';

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ height: staffHeight }}
    >
      {width > 0 && (
        <Svg width={width} height={staffHeight} viewBox={`0 ${top} ${staffWidth} ${staffHeight}`}>
          <G stroke={color} strokeWidth={1}>
            {[TREBLE_TOP, BASS_TOP].flatMap((top) =>
              STAFF_LINE_OFFSETS.map((offset) => (
                <Line
                  key={top + offset}
                  x1={STAFF_LEFT}
                  x2={staffWidth}
                  y1={top + offset}
                  y2={top + offset}
                />
              )),
            )}
            <Line x1={STAFF_LEFT} x2={STAFF_LEFT} y1={TREBLE_TOP} y2={BASS_BOTTOM} />
          </G>
          <Path
            fill={color}
            d="M22 40 C5 54 24 97 6 115 C24 133 5 176 22 190
               C0 179 16 133 2 115 C16 97 0 51 22 40 Z"
          />
          <G x={STAFF_LEFT + 11} y={TREBLE_TOP}>
            <Path
              fill="none"
              stroke={color}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 34 C3 28 13 17 22 23 C34 31 22 48 9 41
                 C-5 34 0 20 12 9 C23 -1 27 -13 21 -20
                 C12 -13 12 -2 14 8 L23 47 C26 61 10 64 9 54"
            />
            <Circle cx={11} cy={54} r={3.5} fill={color} />
          </G>
          <G x={STAFF_LEFT + 11} y={BASS_TOP + LINE_SPACING}>
            <Path
              fill={color}
              d="M3 -2 C6 -12 23 -12 24 1 C25 14 13 24 0 28
                 C12 20 19 12 19 1 C19 -8 8 -10 5 -2 Z"
            />
            <Circle cx={5} cy={0} r={4.5} fill={color} />
            <Circle cx={29} cy={-5} r={2} fill={color} />
            <Circle cx={29} cy={5} r={2} fill={color} />
          </G>
          <G stroke={color} strokeWidth={1}>
            {placedNotes.flatMap(({ ledgerYs, headColumn }, index) => {
              const x = noteStart + headColumn * HEAD_COLUMN_WIDTH;
              return ledgerYs.map((y) => (
                <Line key={`${index}-${y}`} x1={x - LEDGER_HALF_WIDTH} x2={x + LEDGER_HALF_WIDTH} y1={y} y2={y} />
              ));
            })}
          </G>
          {placedNotes.map(({ note, y, headColumn, accidentalColumn }, index) => {
            const x = noteStart + headColumn * HEAD_COLUMN_WIDTH;
            return (
              <G key={`${note.midi}-${index}`}>
                {accidentalColumn !== null && (
                  <G x={noteStart - 14 - accidentalColumn * ACCIDENTAL_COLUMN_WIDTH} y={y}>
                    <Path d={ACCIDENTAL_PATHS[note.accidental]} fill="none" stroke={color} strokeWidth={1.4} />
                  </G>
                )}
                <Ellipse cx={x} cy={y} rx={6} ry={4} fill={color} />
              </G>
            );
          })}
        </Svg>
      )}
    </View>
  );
}
