import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';

type GrandStaffProps = {
  color?: string;
};

const STAFF_LEFT = 28;
const LINE_SPACING = 10;
const STAFF_LINE_OFFSETS = [0, 10, 20, 30, 40];
// Four line spaces outside each staff and seven between them reserve room for ledger lines.
const TREBLE_TOP = 40;
const BASS_TOP = TREBLE_TOP + 11 * LINE_SPACING;
const BASS_BOTTOM = BASS_TOP + 4 * LINE_SPACING;
const HEIGHT = BASS_BOTTOM + 40;

export function GrandStaff({ color = '#ECE9F5' }: GrandStaffProps) {
  const [width, setWidth] = useState(0);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Grand staff with treble and bass clefs"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ height: HEIGHT }}
    >
      {width > 0 && (
        <Svg width={width} height={HEIGHT}>
          <G stroke={color} strokeWidth={1}>
            {[TREBLE_TOP, BASS_TOP].flatMap((top) =>
              STAFF_LINE_OFFSETS.map((offset) => (
                <Line
                  key={top + offset}
                  x1={STAFF_LEFT}
                  x2={width}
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
        </Svg>
      )}
    </View>
  );
}
