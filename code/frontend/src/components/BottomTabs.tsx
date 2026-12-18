import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useLocale } from "../i18n/LocaleContext";
import { ACCENTS, palette, radius } from "../theme";
import type { IconName, ScreenId, TabTarget } from "../types";
import { Txt } from "./primitives";
import { AppIcon } from "./shared";

export function BottomTabs({
  current,
  driver,
  onSelect,
}: {
  current: ScreenId;
  driver: boolean;
  onSelect: (target: TabTarget) => void;
}) {
  const { rtl, tr } = useLocale();
  const tabs: {
    id: TabTarget;
    label: string;
    labelAr: string;
    icon: IconName;
    activeIcon: IconName;
  }[] = driver
    ? [
        { id: "driverHome", label: "Home", labelAr: "الرئيسية", icon: "home-outline", activeIcon: "home" },
        { id: "chat", label: "Messages", labelAr: "الرسائل", icon: "chatbubble-outline", activeIcon: "chatbubble" },
        { id: "activity", label: "Activity", labelAr: "النشاط", icon: "time-outline", activeIcon: "time" },
        { id: "settings", label: "Settings", labelAr: "الإعدادات", icon: "settings-outline", activeIcon: "settings" },
      ]
    : [
        { id: "home", label: "Home", labelAr: "الرئيسية", icon: "home-outline", activeIcon: "home" },
        { id: "chat", label: "Messages", labelAr: "الرسائل", icon: "chatbubble-outline", activeIcon: "chatbubble" },
        { id: "activity", label: "Activity", labelAr: "النشاط", icon: "time-outline", activeIcon: "time" },
        { id: "settings", label: "Settings", labelAr: "الإعدادات", icon: "settings-outline", activeIcon: "settings" },
      ];

  // the same four tabs for both roles (docs/Archive/PASSENGER_UI_PLAN.md); only Home differs
  // the active tab: mint with green for the passenger, teal with white for the driver (design/stitch-mockups)
  const accent = ACCENTS[driver ? "teal" : "green"];
  return (
    <View style={[styles.tabBar, rtl && { flexDirection: "row-reverse" }]}>
      {tabs.map((tab) => {
        const active = current === tab.id;
        const selectedIcon = active ? tab.activeIcon : tab.icon;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tr(tab.label, tab.labelAr)}
            onPress={() => onSelect(tab.id)}
            style={[styles.tabItem, active && { backgroundColor: accent.tab }]}
          >
            <AppIcon
              name={selectedIcon}
              size={20}
              color={active ? accent.onTab : palette.muted}
            />
            <Txt
              size={10}
              weight={active ? "700" : "500"}
              color={active ? accent.onTab : palette.muted}
            >
              {tr(tab.label, tab.labelAr)}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: 12,
    paddingTop: 5,
    paddingBottom: Platform.OS === "ios" ? 5 : 8,
    backgroundColor: palette.surfaceSoft,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.lineFaint,
  },
  tabItem: {
    minWidth: 68,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
  },
});
