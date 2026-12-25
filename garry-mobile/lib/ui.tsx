import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { GarryMark } from "./GarryMark";
import { Icon, type IconName } from "./icons";
import { monoFamily, tint, usePalette, type State } from "./theme";

export function Card({ children, style, tone }: { children: ReactNode; style?: ViewStyle; tone?: State }) {
  const p = usePalette();
  const border = tone ? tint(p[tone], p.line, 0.45) : p.line;
  return <View style={[s.card, { backgroundColor: p.surface, borderColor: border }, style]}>{children}</View>;
}

/** Rows in one card with a hairline between them. */
export function Group({ children }: { children: ReactNode[] }) {
  const p = usePalette();
  return (
    <View style={[s.group, { backgroundColor: p.surface, borderColor: p.line }]}>
      {children.map((row, i) => (
        <View key={i} style={i > 0 && { borderTopWidth: 1, borderTopColor: p.line }}>
          {row}
        </View>
      ))}
    </View>
  );
}

/** A section's name, with what belongs to it on the right. */
export function Section({ title, count, children }: { title: string; count?: number; children?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={s.section}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { color: p.text }]}>
        {title}
      </Text>
      {count ? <Text style={[s.sectionCount, { color: p.muted }]}>{count}</Text> : null}
      <View style={{ flex: 1 }} />
      {children}
    </View>
  );
}

export function Field({ style, ...rest }: TextInputProps) {
  const p = usePalette();
  return (
    <TextInput placeholderTextColor={p.muted} {...rest} style={[s.field, { color: p.text, borderColor: p.lineStrong, backgroundColor: p.surface }, style]} />
  );
}

export function Label({ children, live }: { children: ReactNode; live?: boolean }) {
  const p = usePalette();
  return (
    <View style={s.row}>
      {live && <View style={[s.dot, { backgroundColor: p.work }]} />}
      <Text style={[s.label, { color: p.muted }]}>{children}</Text>
    </View>
  );
}

export function Title({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const p = usePalette();
  return <Text style={[s.title, { color: p.text }, style]}>{children}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: TextStyle }) {
  const p = usePalette();
  return <Text style={[s.body, { color: muted ? p.muted : p.text }, style]}>{children}</Text>;
}

/** Give strong (true or false) to a chip that can be picked: it grows to a size a thumb can hit. */
export function Chip({ children, strong }: { children: ReactNode; strong?: boolean }) {
  const p = usePalette();
  return (
    <View style={[s.chip, strong !== undefined && s.chipPick, { borderColor: strong ? p.primary : p.line, backgroundColor: strong ? p.primary : p.surface2 }]}>
      <Text style={[s.chipText, { color: strong ? p.onPrimary : p.text }]}>{children}</Text>
    </View>
  );
}

export function Pill({ state, children }: { state: State; children: ReactNode }) {
  const p = usePalette();
  return (
    <View accessibilityRole="text" style={[s.pill, { backgroundColor: tint(p[state], p.surface, 0.12) }]}>
      <View style={[s.pillDot, { backgroundColor: p[state] }]} />
      <Text style={[s.pillText, { color: p[state] }]}>{children}</Text>
    </View>
  );
}

type Kind = "primary" | "ghost" | "danger";
const useKind = (kind: Kind) => {
  const p = usePalette();
  if (kind === "primary") return { bg: p.primary, fg: p.onPrimary, border: p.primary };
  if (kind === "danger") return { bg: tint(p.fail, p.surface, 0.08), fg: p.fail, border: tint(p.fail, p.surface, 0.4) };
  return { bg: p.surface, fg: p.text, border: p.lineStrong };
};

export function Button({
  children,
  onPress,
  kind = "primary",
  disabled,
  label,
  icon,
  small,
}: {
  children: ReactNode;
  onPress: () => void;
  kind?: Kind;
  disabled?: boolean;
  label?: string;
  icon?: IconName;
  small?: boolean;
}) {
  const p = usePalette();
  const k = useKind(kind);
  const c = disabled ? { bg: p.surface3, fg: p.muted, border: p.line } : k;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={small ? 6 : undefined}
      style={({ pressed }) => [s.button, small && s.buttonSmall, { backgroundColor: c.bg, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}
    >
      {icon && <Icon name={icon} size={small ? 15 : 18} color={c.fg} />}
      <Text style={[s.buttonText, small && { fontSize: 14 }, { color: c.fg }]}>{children}</Text>
    </Pressable>
  );
}

/** A square button that is only an icon, so it always needs a label. */
export function IconButton({
  icon,
  label,
  onPress,
  kind = "primary",
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  kind?: Kind;
  disabled?: boolean;
}) {
  const p = usePalette();
  const k = useKind(kind);
  const c = disabled ? { bg: p.surface3, fg: p.muted, border: p.line } : k;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.iconButton, { backgroundColor: c.bg, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}
    >
      <Icon name={icon} size={20} color={c.fg} />
    </Pressable>
  );
}

export function Stages({ current }: { current: number }) {
  const p = usePalette();
  return (
    <View style={s.stages}>
      {Array.from({ length: 7 }, (_, i) => (
        <View key={i} style={[s.stage, { backgroundColor: i < current ? p.done : i === current ? p.work : p.surface3 }]} />
      ))}
    </View>
  );
}

export function Loading() {
  return (
    <View style={s.center} accessibilityLabel="Loading" accessibilityRole="progressbar">
      <GarryMark size={44} busy />
    </View>
  );
}

export function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={[s.notice, { borderColor: p.line, backgroundColor: p.surface }]}>
      <Body>{children}</Body>
      {action}
    </View>
  );
}

export type CrewRole = "analyst" | "dev" | "reviewer";

/** Agent names look like garry-analyst, garry-dev, garry-reviewer. */
export function roleOf(agent: string | null | undefined): CrewRole {
  const a = (agent ?? "").toLowerCase();
  return a.includes("analyst") ? "analyst" : a.includes("review") ? "reviewer" : "dev";
}

// Crew icons, the same as the dashboard's (garry-ui/app/Crew.tsx).
const TOOL: Record<CrewRole, string> = {
  analyst: "M6.5 3.5h7.5l4 4v13h-11.5zM14 3.5v4h4M9.5 11.5h5M9.5 14.5h5M9.5 17.5h3",
  dev: "M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13",
  reviewer: "M10.5 4a6.5 6.5 0 110 13 6.5 6.5 0 010-13zM15.3 15.3L20 20M7.8 10.6l1.9 1.9 3.5-3.6",
};

export function CrewFace({ role = "dev", state, size = 34 }: { role?: CrewRole; state: State; size?: number }) {
  const p = usePalette();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`crew-${role}-${state}`}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tint(p[state], p.surface, 0.16),
        borderColor: tint(p[state], p.line, 0.34),
        opacity: state === "idle" ? 0.6 : 1,
      }}
    >
      <Svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24">
        <Path d={TOOL[role]} stroke={p[state]} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
      {state === "fail" && (
        <View
          style={{
            position: "absolute",
            top: -3,
            right: -3,
            width: 11,
            height: 11,
            borderRadius: 6,
            backgroundColor: p.fail,
            borderWidth: 2,
            borderColor: p.surface,
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 12 },
  group: { borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  section: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 34, marginTop: 14 },
  sectionTitle: { fontSize: 20, fontWeight: "700", letterSpacing: -0.4 },
  sectionCount: { fontSize: 17, fontWeight: "500", fontVariant: ["tabular-nums"] },
  field: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, minHeight: 46 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  label: { fontSize: 13, fontWeight: "600" },
  title: { fontSize: 17, fontWeight: "600", letterSpacing: -0.2 },
  body: { fontSize: 15, lineHeight: 21 },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  chipPick: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  chipText: { fontSize: 12, fontFamily: monoFamily },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: "flex-start",
  },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12.5, fontWeight: "600" },
  button: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonSmall: { minHeight: 34, paddingVertical: 5, paddingHorizontal: 12, borderRadius: 10, gap: 6 },
  iconButton: { borderWidth: 1, borderRadius: 12, width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 15, fontWeight: "600" },
  stages: { flexDirection: "row", gap: 3 },
  stage: { flex: 1, height: 5, borderRadius: 3 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  notice: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
});
