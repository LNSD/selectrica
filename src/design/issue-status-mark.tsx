import type { ReactNode } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Member } from './palette';
import { type IssueStatusShape, markSize } from './state-marks';
import { useTheme } from './theme';

/**
 * An issue's workflow status as one symbol. Each shape is a drawing of its own, so the colour never tells the status
 * alone. It is drawn on a grid of 14, and every measure grows with `size`, in points.
 */
export const IssueStatusMark = ({
  shape,
  color,
  size = markSize,
}: {
  readonly shape: IssueStatusShape;
  readonly color: Member;
  readonly size?: number;
}) => {
  const { colors } = useTheme();
  const ink = colors[color];
  const ring = <Circle cx={7} cy={7} r={6} fill="none" stroke={ink} strokeWidth={1.5} />;
  const line = (d: string) => (
    <Path d={d} fill="none" stroke={ink} strokeWidth={1.5} strokeLinecap="round" />
  );
  const drawings: { readonly [S in IssueStatusShape]: ReactNode } = {
    circle: ring,
    dotted: (
      <Circle
        cx={7}
        cy={7}
        r={6}
        fill="none"
        stroke={ink}
        strokeWidth={1.5}
        strokeDasharray={[1.2, 2.2]}
        strokeLinecap="round"
      />
    ),
    half: (
      <>
        {ring}
        <Path d="M7 7V3.5A3.5 3.5 0 0 1 7 10.5Z" fill={ink} />
      </>
    ),
    three_quarters: (
      <>
        {ring}
        <Path d="M7 7V3.5A3.5 3.5 0 1 1 3.5 7Z" fill={ink} />
      </>
    ),
    check: (
      <>
        <Circle cx={7} cy={7} r={6.75} fill={ink} />
        <Path
          d="M4.2 7.3L6.1 9.2L9.8 5.3"
          fill="none"
          stroke={colors.background}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
    slash: (
      <>
        {ring}
        {line('M4.6 9.4L9.4 4.6')}
      </>
    ),
    cross: (
      <>
        {ring}
        {line('M4.8 4.8L9.2 9.2M9.2 4.8L4.8 9.2')}
      </>
    ),
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 14 14">
      {drawings[shape]}
    </Svg>
  );
};
