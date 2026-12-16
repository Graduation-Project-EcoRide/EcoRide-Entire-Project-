import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocale } from "../i18n/LocaleContext";
import { useAccent } from "../state/SessionContext";
import { palette, radius, type Tone } from "../theme";
import { Card, Txt } from "./primitives";
import { greetingPeriod } from "../utils";
import { shared } from "./sharedStyles";

/** The greeting for the Jordan time of day, for the top of both home screens (UC-ER-02 opens Home; DI-13). */
export function useGreeting() {
  const { tr } = useLocale();
  const period = greetingPeriod(new Date());
  return period === "morning" ? tr("Good morning,", "صباح الخير،") : period === "afternoon" ? tr("Good afternoon,", "مساء الخير،") : tr("Good evening,", "مساء الخير،");
}

export function AppIcon({
  name,
  color = "accent",
  size = 20,
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  /** A colour, or "accent" (the default): the current role's colour. */
  color?: string;
  size?: number;
}) {
  const accent = useAccent();
  return <Ionicons name={name} color={color === "accent" ? accent.main : color} size={size} />;
}

export function BrandMark({ dark = false }: { dark?: boolean }) {
  return (
    <View style={styles.brandLockup}>
      <View style={[styles.brandLeaf, dark && { backgroundColor: palette.mint }]}>
        <AppIcon name="leaf" color={dark ? palette.teal : palette.white} size={18} />
      </View>
      <Txt size={30} weight="800" color={dark ? palette.white : palette.green}>
        EcoRide
      </Txt>
    </View>
  );
}

export function Avatar({
  initials,
  size = 42,
  tone: toneProp,
}: {
  initials: string;
  size?: number;
  tone?: Tone;
}) {
  const roleTone = useAccent().tone;
  const tone = toneProp ?? roleTone;
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
        tone === "teal" && { backgroundColor: palette.tealSoft },
      ]}
    >
      <Txt size={size * 0.3} weight="800" color={tone === "teal" ? palette.teal : palette.green}>
        {initials}
      </Txt>
    </View>
  );
}

export function SettingRow({
  icon,
  title,
  detail,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const { rtl } = useLocale();
  const accent = useAccent();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.settingRow, rtl && { flexDirection: "row-reverse" }]}>
      <View style={[shared.settingIcon, { backgroundColor: accent.soft }]}><AppIcon name={icon} /></View>
      <View style={{ flex: 1 }}>
        <Txt size={14} weight="700">{title}</Txt>
        <Txt size={12} color={palette.muted}>{detail}</Txt>
      </View>
      <AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.muted} size={17} />
    </Pressable>
  );
}

/**
 * Avatar plus a flexible text column and an optional trailing element, in one row.
 * Owns the row layout and its Arabic flip; call sites keep their own <Txt> children.
 */
export function PersonRow({
  avatar,
  children,
  trailing,
}: {
  avatar: React.ReactNode;
  children: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  const { rtl } = useLocale();
  return (
    <View style={[styles.person, rtl && { flexDirection: "row-reverse" }]}>
      {avatar}
      <View style={{ flex: 1 }}>{children}</View>
      {trailing}
    </View>
  );
}
/** A label and a value (or control) on one row, spaced apart. Owns the row flip; children stay at the call site. */
export function InfoRow({ children }: { children: React.ReactNode }) {
  const { rtl } = useLocale();
  return <View style={[styles.infoRow, rtl && { flexDirection: "row-reverse" }]}>{children}</View>;
}
/**
 * A dashed, tappable box for adding a file or document. Owns the shell and its row flip;
 * the icon, the text column and any trailing icon are passed as children.
 */
export function UploadBox({
  onPress,
  children,
}: {
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { rtl } = useLocale();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.uploadBox, rtl && { flexDirection: "row-reverse" }]}>
      {children}
    </Pressable>
  );
}
/**
 * A row (or wrapping group) of selectable pills. Owns the layout, the selected look and the
 * row flip. `variant="pill"` is the equal-width pill row; `"chip"` is the compact wrapping chip.
 * Every pill has the radio role and a selected state, so screen readers announce the choice.
 */
export function ChoiceChips<T extends string>({
  options,
  value,
  onSelect,
  variant = "pill",
}: {
  options: { value: T; label: string }[];
  value: T;
  onSelect: (value: T) => void;
  variant?: "pill" | "chip";
}) {
  const { rtl } = useLocale();
  const accent = useAccent();
  const pill = variant === "pill";
  return (
    <View style={[pill ? styles.choiceRow : styles.categoryWrap, rtl && { flexDirection: "row-reverse" }]}>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onSelect(option.value)}
            style={[
              pill ? [styles.choice, { borderColor: accent.main }] : styles.categoryChip,
              selected && { backgroundColor: accent.main, borderColor: accent.main },
            ]}
          >
            <Txt size={pill ? 13 : 12} weight="700" color={selected ? palette.white : accent.main}>
              {option.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The coloured balance card shell, in the current role's colour (green, or teal for the driver). Contents are children. */
export function WalletCard({ children }: { children: React.ReactNode }) {
  const accent = useAccent();
  return <Card style={[styles.walletCard, { backgroundColor: accent.main, borderColor: accent.main }]}>{children}</Card>;
}

const styles = StyleSheet.create({
  walletCard: {
    backgroundColor: palette.green,
    borderColor: palette.green,
    padding: 20,
  },
  choiceRow: {
    flexDirection: "row",
    gap: 10,
  },
  choice: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.white,
  },
  categoryWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  categoryChip: {
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.borderMint,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.white,
  },
  uploadBox: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: radius.medium,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: palette.borderSage,
    backgroundColor: palette.surfaceTint,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    flex: 1,
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  brandLeaf: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.green,
    alignItems: "center",
    justifyContent: "center",
  },
  avatar: {
    backgroundColor: palette.greenSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  settingRow: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 13,
    borderRadius: radius.medium,
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.lineCard,
  },
});
