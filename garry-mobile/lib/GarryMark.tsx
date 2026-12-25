import { useEffect, useId, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, G, Mask, Path } from "react-native-svg";
import mark from "../assets/mark.json";
import { usePalette } from "./theme";

const Rings = Animated.createAnimatedComponent(Path);
const body = (color: string) => (
  <>
    <Path d={mark.main} fill="none" stroke={color} strokeWidth={15.5} strokeLinecap="round" strokeLinejoin="round" />
    <Path d={mark.tail} fill={color} />
  </>
);

/**
 * Garry's mark, the same worm as the dashboard's. The geometry in assets/mark.json is written by
 * garry-tool/scripts/brand.mjs. While busy, the rings travel from tail to head, unless the phone asks for less motion.
 */
export function GarryMark({ size = 40, busy = false }: { size?: number; busy?: boolean }) {
  const id = `garry-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [crawl] = useState(() => new Animated.Value(0));
  const [still, setStill] = useState(true);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!busy || still) return;
    // one ring's period is 8.5 units, so the loop has no visible seam
    const loop = Animated.loop(Animated.timing(crawl, { toValue: -8.5, duration: 900, easing: Easing.linear, useNativeDriver: false }));
    loop.start();
    return () => {
      loop.stop();
      crawl.setValue(0);
    };
  }, [busy, still, crawl]);

  return (
    <View testID="garry-mark" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <Mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
            {body("#ffffff")}
          </Mask>
        </Defs>
        {body(mark.colors.worm)}
        <G mask={`url(#${id})`}>
          <Rings d={mark.center} fill="none" stroke={mark.colors.ring} strokeWidth={22} strokeDasharray="1.1 7.4" strokeDashoffset={crawl} />
          <Path d={mark.clitellum} fill="none" stroke={mark.colors.clay} strokeWidth={22} />
        </G>
      </Svg>
    </View>
  );
}

/** The mark with the name beside it, as in the logo. */
export function GarryLogo({ size = 40, busy }: { size?: number; busy?: boolean }) {
  const p = usePalette();
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="Garry" style={s.logo}>
      <GarryMark size={size} busy={busy} />
      <Text style={[s.name, { color: p.text, fontSize: size * 0.66, lineHeight: size * 0.86 }]}>garry</Text>
    </View>
  );
}

const s = StyleSheet.create({
  logo: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontWeight: "600", letterSpacing: -0.8 },
});
