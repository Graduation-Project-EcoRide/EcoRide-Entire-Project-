import { useState } from "react";
import { View } from "react-native";
import type { DriverDocumentType, DriverProfile } from "../../api/driver";
import { errorMessage } from "../../api/errors";
import { formatDate, formatMoney } from "../../api/format";
import { reasonText } from "../../api/reasons";
import { Button, Card, Chip, Notice, PageScroll, Txt } from "../../components/primitives";
import { InfoRow } from "../../components/shared";
import { useDriverProfile } from "../../driver/useDriverProfile";
import { useLocale } from "../../i18n/LocaleContext";
import { usePublicSettings } from "../../settings/SettingsContext";
import { palette } from "../../theme";
import { ApplicationForm, RenewalForm, VehicleChangeForm } from "./driverForms";
import { DocumentStatusChip } from "./driverFormParts";

type View_ = "apply" | "renewal" | "vehicle" | null;

const documentTitle = (type: DriverDocumentType, tr: (en: string, ar: string) => string) =>
  type === "driving_licence" ? tr("Driving licence", "رخصة القيادة") : type === "vehicle_licence" ? tr("Vehicle licence", "رخصة المركبة") : tr("Insurance", "التأمين");

function Row({ label, value }: { label: string; value: string }) {
  return (
    <InfoRow>
      <Txt size={13} color={palette.muted}>{label}</Txt>
      <Txt size={14} weight="700">{value}</Txt>
    </InfoRow>
  );
}

/**
 * Becoming a driver and staying one (FR01, FR13, UC-ER-15, UC-ER-18). What it shows follows the server: the application
 * form for a user who never applied; the status of a pending, rejected, approved or suspended driver with the actions
 * that status allows (apply again, send renewed documents, change the vehicle). A driver notification reloads it.
 */
export function DriverApplyScreen() {
  const { tr, rtl } = useLocale();
  const { profile, loaded, error, reload, setProfile } = useDriverProfile();
  const settings = usePublicSettings();
  const [view, setView] = useState<View_>(null);

  if (!loaded) return <PageScroll><Txt size={14} color={palette.muted}>{tr("Loading…", "جارٍ التحميل…")}</Txt></PageScroll>;
  if (error && !profile) {
    return (
      <PageScroll>
        <Notice>{errorMessage(error, tr)}</Notice>
        <Button title={tr("Try again", "حاول مجدداً")} secondary onPress={reload} />
      </PageScroll>
    );
  }

  const sent = (next: DriverProfile) => {
    setProfile(next);
    setView(null);
  };
  const back = () => setView(null);
  const shown: View_ = view ?? (profile === null ? "apply" : null);

  if (shown === "apply") {
    return (
      <PageScroll>
        <Notice>{tr("An administrator checks your documents and your vehicle (electric or hybrid) before you can offer rides.", "يتحقق المسؤول من وثائقك ومركبتك (كهربائية أو هجينة) قبل أن تتمكن من عرض الرحلات.")}</Notice>
        <ApplicationForm onSent={sent} {...(profile ? { onCancel: back } : {})} />
      </PageScroll>
    );
  }
  if (shown === "renewal") return <PageScroll><RenewalForm onSent={sent} onCancel={back} /></PageScroll>;
  if (shown === "vehicle") return <PageScroll><VehicleChangeForm onSent={sent} onCancel={back} /></PageScroll>;
  if (!profile) return <PageScroll>{null}</PageScroll>;

  const waiting = profile.pendingItem;
  const rejectedDocuments = profile.documents.filter((document) => document.status === "rejected" && document.rejectReason);
  const vehicle = profile.vehicle;

  return (
    <PageScroll>
      {profile.status === "pending" ? (
        <Card>
          <Chip label={tr("Waiting for review", "بانتظار المراجعة")} tone="amber" />
          <Txt size={18} weight="800" color="accent">{tr("Your application is being reviewed", "طلبك قيد المراجعة")}</Txt>
          <Txt size={13} color={palette.muted}>{tr("An administrator checks your documents. You will be notified when there is a decision.", "يتحقق المسؤول من وثائقك. سيصلك إشعار عند صدور القرار.")}</Txt>
        </Card>
      ) : null}

      {profile.status === "rejected" ? (
        <Card>
          <Chip label={tr("Rejected", "مرفوض")} tone="gray" />
          <Txt size={18} weight="800" color="accent">{tr("Your application was rejected", "تم رفض طلبك")}</Txt>
          {rejectedDocuments.map((document) => (
            <Txt key={document.id} size={13} color={palette.muted}>{`${documentTitle(document.type, tr)}: ${reasonText(document.rejectReason ?? "", tr)}`}</Txt>
          ))}
          <Button title={tr("Apply again", "التقديم مجدداً")} onPress={() => setView("apply")} />
        </Card>
      ) : null}

      {profile.status === "approved" ? (
        <Card>
          <Chip label={tr("Approved driver", "سائق معتمد")} tone="green" />
          {profile.reverificationDate ? <Row label={tr("Documents valid until", "الوثائق سارية حتى")} value={formatDate(profile.reverificationDate, rtl)} /> : null}
          {settings ? <Txt size={12} color={palette.muted}>{tr(`To offer a ride, keep at least ${formatMoney(settings.driverMinBalance, tr)} available in your wallet.`, `لعرض رحلة، أبقِ ${formatMoney(settings.driverMinBalance, tr)} على الأقل متاحاً في محفظتك.`)}</Txt> : null}
        </Card>
      ) : null}

      {profile.status === "suspended" ? (
        <Card>
          <Chip label={tr("Suspended", "موقوف")} tone="amber" />
          <Txt size={18} weight="800" color="accent">{tr("Your driver role is suspended", "تم إيقاف دورك كسائق")}</Txt>
          <Txt size={13} color={palette.muted}>{tr("It comes back when an administrator approves your renewed documents.", "يعود عندما يوافق المسؤول على وثائقك المجددة.")}</Txt>
        </Card>
      ) : null}

      {profile.status === "approved" || profile.status === "suspended" ? (
        <Card>
          <Txt size={16} weight="800" color="accent">{tr("Your vehicle", "مركبتك")}</Txt>
          <Row label={tr("Vehicle", "المركبة")} value={`${vehicle.model} · ${vehicle.color}`} />
          <Row label={tr("Plate number", "رقم اللوحة")} value={vehicle.plateNumber} />
          <Row label={tr("Type", "النوع")} value={vehicle.type === "electric" ? tr("Electric", "كهربائية") : tr("Hybrid", "هجينة")} />
          <Row label={tr("Seats (driver included)", "المقاعد (مع السائق)")} value={String(vehicle.seatCapacity)} />
          {profile.pendingVehicle ? (
            <Notice>{tr(`A vehicle change is waiting for review: ${profile.pendingVehicle.model} (${profile.pendingVehicle.plateNumber}). You cannot offer new rides until it is decided.`, `تغيير المركبة بانتظار المراجعة: ${profile.pendingVehicle.model} (${profile.pendingVehicle.plateNumber}). لا يمكنك عرض رحلات جديدة حتى يصدر القرار.`)}</Notice>
          ) : null}
          {waiting === "renewal" ? <Notice>{tr("Your renewed documents are waiting for review.", "وثائقك المجددة بانتظار المراجعة.")}</Notice> : null}
          {waiting === null ? (
            <View style={{ gap: 10 }}>
              <Button title={tr("Send renewed documents", "إرسال الوثائق المجددة")} secondary onPress={() => setView("renewal")} />
              {profile.status === "approved" ? <Button title={tr("Change vehicle", "تغيير المركبة")} secondary onPress={() => setView("vehicle")} /> : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      {profile.documents.length > 0 ? (
        <Card>
          <Txt size={16} weight="800" color="accent">{tr("Your documents", "وثائقك")}</Txt>
          {profile.documents.map((document) => (
            <View key={document.id} style={{ gap: 4 }}>
              <Row label={documentTitle(document.type, tr)} value={document.expiryDate ? formatDate(document.expiryDate, rtl) : "—"} />
              <DocumentStatusChip status={document.status} />
            </View>
          ))}
        </Card>
      ) : null}
    </PageScroll>
  );
}
