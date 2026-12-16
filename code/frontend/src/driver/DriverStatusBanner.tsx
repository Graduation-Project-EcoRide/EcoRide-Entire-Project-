import { View } from "react-native";
import { Button, Notice } from "../components/primitives";
import { useLocale } from "../i18n/LocaleContext";
import { useNavigation } from "../state/NavigationContext";
import { useSession } from "../state/SessionContext";

/**
 * A notice at the top of Driver home when the driver's status limits what they can do: a suspension (renewed documents
 * are needed) or a vehicle change waiting for review (no new rides until it is decided). Renders nothing otherwise.
 */
export function DriverStatusBanner() {
  const { tr } = useLocale();
  const { go } = useNavigation();
  const { me } = useSession();
  const driver = me?.driver;
  if (!driver) return null;
  const suspended = driver.status === "suspended";
  if (!suspended && !driver.pendingVehicleChange) return null;
  return (
    <View style={{ gap: 8 }}>
      <Notice>
        {suspended
          ? tr("Your driver role is suspended until your renewed documents are approved. You cannot offer rides.", "تم إيقاف دورك كسائق إلى أن تتم الموافقة على وثائقك المجددة. لا يمكنك عرض رحلات.")
          : tr("A vehicle change is waiting for review. You cannot offer new rides until it is decided.", "تغيير المركبة بانتظار المراجعة. لا يمكنك عرض رحلات جديدة حتى يصدر القرار.")}
      </Notice>
      {suspended ? <Button title={tr("Send renewed documents", "إرسال الوثائق المجددة")} secondary tone="teal" compact onPress={() => go("driverApply")} /> : null}
    </View>
  );
}
