import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { DateTimeField } from "../../components/DateTimeField";
import { documentRefusal, pickDocument } from "../../components/pickFile";
import { Chip, Field, Txt } from "../../components/primitives";
import { AppIcon, ChoiceChips, UploadBox } from "../../components/shared";
import { useLocale } from "../../i18n/LocaleContext";
import { useAccent } from "../../state/SessionContext";
import { palette } from "../../theme";
import type { ChosenDocument, VehicleType } from "../../types";

type Tr = (en: string, ar: string) => string;

/** Opens the system file picker for a document and hands the choice to `set`; a refused file is explained with `showNotice`. */
export async function chooseDocument(set: (document: ChosenDocument) => void, showNotice: (message: string) => void, tr: Tr) {
  const picked = await pickDocument();
  if (!picked) return;
  if ("refused" in picked) showNotice(documentRefusal(picked.refused, tr));
  else set(picked);
}

/** The vehicle: plate, model, colour, seats (2 to 9, the driver included) and the type. */
export function VehicleFields({
  values,
  setters,
}: {
  values: { plateNumber: string; vehicleModel: string; vehicleColor: string; vehicleSeats: string; vehicleType: VehicleType };
  setters: {
    setPlateNumber: (value: string) => void;
    setVehicleModel: (value: string) => void;
    setVehicleColor: (value: string) => void;
    setVehicleSeats: (value: string) => void;
    setVehicleType: (value: VehicleType) => void;
  };
}) {
  const { tr } = useLocale();
  return (
    <>
      <Field
        label={tr("Plate number", "رقم اللوحة")}
        placeholder="12-34567"
        autoCapitalize="characters"
        value={values.plateNumber}
        onChangeText={setters.setPlateNumber}
        maxLength={15}
      />
      <Field
        label={tr("Vehicle make and model", "الشركة والطراز")}
        placeholder={tr("e.g. Hyundai Ioniq", "مثال: هيونداي أيونيك")}
        value={values.vehicleModel}
        onChangeText={setters.setVehicleModel}
        maxLength={60}
      />
      <Field label={tr("Colour", "اللون")} placeholder={tr("e.g. White", "مثال: أبيض")} value={values.vehicleColor} onChangeText={setters.setVehicleColor} maxLength={30} />
      <Field
        label={tr("Seats in the vehicle (driver included)", "عدد المقاعد في المركبة (مع السائق)")}
        placeholder="4"
        keyboardType="number-pad"
        value={values.vehicleSeats}
        onChangeText={setters.setVehicleSeats}
        maxLength={1}
      />
      <ChoiceChips
        options={(["Electric", "Hybrid"] as const).map((type) => ({ value: type, label: tr(type, type === "Electric" ? "كهربائية" : "هجينة") }))}
        value={values.vehicleType}
        onSelect={setters.setVehicleType}
      />
    </>
  );
}

/** One document: a button that opens the file picker, and the chosen file's name. */
export function DocumentField({ title, hint, document, onChoose }: { title: string; hint: string; document: ChosenDocument | null; onChoose: () => void }) {
  return (
    <UploadBox onPress={onChoose}>
      <AppIcon name="document-text-outline" color="accent" size={22} />
      <View style={{ flex: 1 }}>
        <Txt size={14} weight="700">{title}</Txt>
        <Txt size={12} color={palette.muted}>{document ? document.name : hint}</Txt>
      </View>
      <AppIcon name={document ? "checkmark-circle" : "add-circle-outline"} color={document ? palette.green : "accent"} size={20} />
    </UploadBox>
  );
}

/** The expiry date of a licence: after today, so the picker offers tomorrow onwards. */
export function ExpiryField({ label, value, onChange }: { label: string; value: Date | null; onChange: (date: Date) => void }) {
  const { tr } = useLocale();
  const [tomorrow] = useState(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
  return (
    <DateTimeField
      label={label}
      value={value}
      onChange={onChange}
      placeholder={tr("Choose the expiry date", "اختر تاريخ الانتهاء")}
      minimumDate={tomorrow}
      dateOnly
    />
  );
}

export function TermsRow({ accepted, onToggle }: { accepted: boolean; onToggle: () => void }) {
  const { tr, rtl } = useLocale();
  const accent = useAccent();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: accepted }}
      onPress={onToggle}
      style={[styles.termsRow, rtl && { flexDirection: "row-reverse" }]}
    >
      <View style={[styles.checkbox, accepted && { backgroundColor: accent.main, borderColor: accent.main }]}>
        {accepted ? <AppIcon name="checkmark" color={palette.white} size={14} /> : null}
      </View>
      <Txt size={13} color={palette.muted} style={{ flex: 1 }}>
        {tr("I agree to the driver and background-check terms.", "أوافق على شروط السائق والتحقق من الخلفية.")}
      </Txt>
    </Pressable>
  );
}

/** The status chip of a submitted document. */
export function DocumentStatusChip({ status }: { status: "pending" | "approved" | "rejected" }) {
  const { tr } = useLocale();
  return status === "approved" ? (
    <Chip label={tr("Approved", "مقبولة")} tone="green" />
  ) : status === "rejected" ? (
    <Chip label={tr("Rejected", "مرفوضة")} tone="gray" />
  ) : (
    <Chip label={tr("Waiting for review", "بانتظار المراجعة")} tone="amber" />
  );
}

const styles = StyleSheet.create({
  termsRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: palette.borderMuted,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.white,
  },
});
