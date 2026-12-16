export const palette = {
  background: "#F7FAF7",
  surface: "#FFFFFF",
  // Pure white for text/icons on colored fills and for plain white backgrounds.
  // Same value as `surface`, kept separate so "card surface" can change without
  // touching white-on-green text.
  white: "#FFFFFF",
  surfaceSoft: "#F1F4F1",
  line: "#DCE4DC",
  text: "#181C1B",
  muted: "#667168",
  green: "#006E21",
  mint: "#98FB98",
  greenSoft: "#E5F7E8",
  teal: "#004F45",
  tealSoft: "#D9F0EB",
  warning: "#986A00",
  warningSoft: "#FFF4D6",
  danger: "#A33F36",
  dangerSoft: "#FCE8E5",

  // One-off shades that were hard-coded in screens and components. Same values as before: they are
  // named by use, and near-duplicates are deliberately NOT merged (merging would change pixels).
  lineFaint: "#E5EAE5",
  mapLand: "#E8F1E8",
  mapCredit: "rgba(255,255,255,0.8)",
  placeholder: "#98A39A",
  greenDeep: "#315B3B",
  lineCard: "#E6ECE6",
  shadowGreen: "#0B3D2E",
  borderGreen: "#9BB8A2",
  greenWash: "#EEF7EF",
  greenWashLine: "#D9ECDC",
  greenText: "#426349",
  borderMint: "#9AB8A8",
  borderSage: "#AFC7B3",
  surfaceTint: "#F9FCF9",
  whiteGlass65: "rgba(255,255,255,0.65)",
  greenMid: "#6A9F6E",
  borderOtp: "#BFCFC2",
  whiteGlass50: "rgba(255,255,255,0.5)",
  borderMuted: "#94A69A",
  onTeal: "#CDECE5",
  tealWash: "#F1F7F5",
  onGreen: "#E7F5EA",
  accentOrange: "#E47A52",
  bubbleOwn: "#E1F5E4",
  trackOff: "#D4DCD5",
  trackOn: "#B9EBC2",
  dangerLine: "#F0C9C4",
  loginBackdrop: "#A8E2B6",
  overlay: "rgba(0, 0, 0, 0.45)",
  black: "#000",
};

/** A role's colour family. */
export type Tone = "green" | "teal";

/**
 * The colours of a role (design/stitch-mockups): the passenger's light green (green actions, mint highlights) and the
 * driver's dark green (teal). Base components and shared screens take the role's accent from `useAccent()`
 * (state/SessionContext) instead of a fixed colour, so one screen (Wallet, Settings, Become a driver) follows the role.
 */
export const ACCENTS = {
  green: { tone: "green", main: palette.green, soft: palette.greenSoft, wash: palette.greenWash, tab: palette.mint, onTab: palette.green },
  teal: { tone: "teal", main: palette.teal, soft: palette.tealSoft, wash: palette.tealWash, tab: palette.teal, onTab: palette.white },
} as const;

export const radius = {
  card: 28,
  medium: 20,
  small: 14,
  pill: 999,
};
