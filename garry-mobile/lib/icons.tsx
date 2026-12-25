import Svg, { Path } from "react-native-svg";

// The same family as the dashboard's icons (garry-ui/app/icons.tsx): 24px grid, 1.7 stroke, round ends.
const PATHS = {
  settings: "M4 7h9M18.5 7H20M4 17h1.5M11 17h9M15.75 4.75a2.25 2.25 0 110 4.5 2.25 2.25 0 010-4.5zM8.25 14.75a2.25 2.25 0 110 4.5 2.25 2.25 0 010-4.5z",
  plus: "M12 5v14M5 12h14",
  send: "M12 19V5M6 11l6-6 6 6",
  next: "M9.5 6l6 6-6 6",
  stop: "M8 6.5h8A1.5 1.5 0 0117.5 8v8a1.5 1.5 0 01-1.5 1.5H8A1.5 1.5 0 016.5 16V8A1.5 1.5 0 018 6.5z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  inbox: "M4 13.5l2.6-7.2A1.5 1.5 0 018 5.3h8a1.5 1.5 0 011.4 1L20 13.5V17a1.7 1.7 0 01-1.7 1.7H5.7A1.7 1.7 0 014 17v-3.5zM4 13.5h4.5l1.2 2h4.6l1.2-2H20",
  working: "M3 12h4l3-7 4 14 3-7h4",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={PATHS[name]} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
