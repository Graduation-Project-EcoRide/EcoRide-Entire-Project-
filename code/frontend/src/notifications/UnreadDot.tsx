import { StyleSheet, View } from "react-native";
import { palette } from "../theme";
import { useNotifications } from "./NotificationsContext";

/** The small dot on a notification bell, shown only while something is unread. Put it inside the bell's button. */
export function UnreadDot() {
  const { unreadCount } = useNotifications();
  return unreadCount > 0 ? <View style={styles.dot} testID="unread-dot" /> : null;
}

const styles = StyleSheet.create({
  dot: {
    position: "absolute",
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: palette.accentOrange,
    top: 9,
    right: 10,
  },
});
