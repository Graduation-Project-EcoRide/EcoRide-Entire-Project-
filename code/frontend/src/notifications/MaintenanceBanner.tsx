import { Pressable, View } from "react-native";
import { Notice, Txt } from "../components/primitives";
import { useLocale } from "../i18n/LocaleContext";
import { notificationText } from "./describe";
import { useNotifications } from "./NotificationsContext";

/** The planned-maintenance announcement (UC-ER-11, 1a), shown on the home screens until the user closes it. */
export function MaintenanceBanner() {
  const { tr } = useLocale();
  const { maintenance, dismissMaintenance } = useNotifications();
  if (!maintenance) return null;
  return (
    <View style={{ gap: 6 }}>
      <Notice>{notificationText(maintenance, tr)}</Notice>
      <Pressable accessibilityRole="button" onPress={dismissMaintenance} style={{ alignSelf: "flex-end", paddingHorizontal: 6, paddingVertical: 4 }}>
        <Txt size={12} weight="700" color="accent">{tr("Dismiss", "إخفاء")}</Txt>
      </Pressable>
    </View>
  );
}
