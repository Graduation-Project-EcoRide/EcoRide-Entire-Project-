import { useState } from "react";
import { applyAsDriver, changeVehicle, renewDocuments, type DriverProfile, type VehicleInput } from "../../api/driver";
import { errorMessage } from "../../api/errors";
import { toDateOnly } from "../../api/format";
import { Button, Card, Notice, Txt } from "../../components/primitives";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useSession } from "../../state/SessionContext";
import type { ChosenDocument, VehicleType } from "../../types";
import { normalizePlate, validateDriverApplication, validateRenewal, validateVehicleChange } from "../../validation";
import { chooseDocument, DocumentField, ExpiryField, TermsRow, VehicleFields } from "./driverFormParts";

type Tr = (en: string, ar: string) => string;

/** The message for the first problem a form's validator found. */
function problemText(reason: string, tr: Tr): string {
  switch (reason) {
    case "plate":
      return tr("Enter the plate number: capital letters, digits and \"-\", up to 15 characters.", "أدخل رقم اللوحة: أحرف كبيرة وأرقام وعلامة \"-\"، حتى 15 حرفاً.");
    case "model":
      return tr("Enter the vehicle make and model (up to 60 characters).", "أدخل الشركة والطراز (حتى 60 حرفاً).");
    case "color":
      return tr("Enter the vehicle colour (up to 30 characters).", "أدخل لون المركبة (حتى 30 حرفاً).");
    case "seats":
      return tr("Enter the seats in the vehicle, from 2 to 9 (the driver included).", "أدخل عدد المقاعد في المركبة من 2 إلى 9 (مع السائق).");
    case "drivingLicence":
      return tr("Add your driving licence.", "أضف رخصة القيادة.");
    case "drivingLicenceExpiry":
      return tr("Choose the driving licence's expiry date (it must be after today).", "اختر تاريخ انتهاء رخصة القيادة (يجب أن يكون بعد اليوم).");
    case "vehicleLicence":
      return tr("Add the vehicle licence.", "أضف رخصة المركبة.");
    case "vehicleLicenceExpiry":
      return tr("Choose the vehicle licence's expiry date (it must be after today).", "اختر تاريخ انتهاء رخصة المركبة (يجب أن يكون بعد اليوم).");
    case "insurance":
      return tr("Add the insurance document.", "أضف وثيقة التأمين.");
    case "terms":
      return tr("Accept the driver terms to continue.", "اقبل شروط السائق للمتابعة.");
    default:
      return tr("Add at least one renewed licence with its new expiry date.", "أضف رخصة واحدة مجددة على الأقل مع تاريخ انتهائها الجديد.");
  }
}

const vehicleInput = (v: { plateNumber: string; vehicleModel: string; vehicleColor: string; vehicleSeats: string; vehicleType: VehicleType }): VehicleInput => ({
  plateNumber: normalizePlate(v.plateNumber),
  vehicleModel: v.vehicleModel.trim(),
  vehicleColor: v.vehicleColor.trim(),
  vehicleType: v.vehicleType === "Electric" ? "electric" : "hybrid",
  seatCapacity: Number(v.vehicleSeats.trim()),
});

/** The first application, or a new one after a rejection (FR01, UC-ER-15). The fields stay in the app state, so they survive leaving the screen. */
export function ApplicationForm({ onSent, onCancel }: { onSent: (profile: DriverProfile) => void; onCancel?: () => void }) {
  const { tr } = useLocale();
  const { showNotice } = useNavigation();
  const { refreshMe } = useSession();
  const s = useAppState();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const check = validateDriverApplication({
      plateNumber: s.plateNumber, vehicleModel: s.vehicleModel, vehicleColor: s.vehicleColor, vehicleSeats: s.vehicleSeats,
      drivingLicence: s.drivingLicenceDoc, drivingLicenceExpiry: s.drivingLicenceExpiry,
      vehicleLicence: s.vehicleLicenceDoc, vehicleLicenceExpiry: s.vehicleLicenceExpiry,
      insurance: s.insuranceDoc, termsAccepted: s.termsAccepted, today: new Date(),
    });
    if (!check.ok) {
      showNotice(problemText(check.reason, tr));
      return;
    }
    setBusy(true);
    try {
      const profile = await applyAsDriver({
        vehicle: vehicleInput(s),
        drivingLicence: s.drivingLicenceDoc as ChosenDocument,
        drivingLicenceExpiry: toDateOnly(s.drivingLicenceExpiry as Date),
        vehicleLicence: s.vehicleLicenceDoc as ChosenDocument,
        vehicleLicenceExpiry: toDateOnly(s.vehicleLicenceExpiry as Date),
        insurance: s.insuranceDoc as ChosenDocument,
      });
      s.setPlateNumber("");
      s.setVehicleModel("");
      s.setVehicleColor("");
      s.setVehicleSeats("");
      s.setDrivingLicenceDoc(null);
      s.setDrivingLicenceExpiry(null);
      s.setVehicleLicenceDoc(null);
      s.setVehicleLicenceExpiry(null);
      s.setInsuranceDoc(null);
      s.setTermsAccepted(false);
      onSent(profile);
      showNotice(tr("Application sent. An administrator will review your documents.", "تم إرسال الطلب. سيراجع المسؤول وثائقك."));
      await refreshMe().catch(() => undefined);
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card>
        <Txt size={18} weight="800" color="accent">{tr("Vehicle details", "بيانات المركبة")}</Txt>
        <VehicleFields
          values={{ plateNumber: s.plateNumber, vehicleModel: s.vehicleModel, vehicleColor: s.vehicleColor, vehicleSeats: s.vehicleSeats, vehicleType: s.vehicleType }}
          setters={{ setPlateNumber: s.setPlateNumber, setVehicleModel: s.setVehicleModel, setVehicleColor: s.setVehicleColor, setVehicleSeats: s.setVehicleSeats, setVehicleType: s.setVehicleType }}
        />
      </Card>
      <Card>
        <Txt size={18} weight="800" color="accent">{tr("Required documents", "الوثائق المطلوبة")}</Txt>
        <DocumentField title={tr("Driving licence", "رخصة القيادة")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={s.drivingLicenceDoc} onChoose={() => chooseDocument(s.setDrivingLicenceDoc, showNotice, tr)} />
        <ExpiryField label={tr("Driving licence expires on", "تنتهي رخصة القيادة في")} value={s.drivingLicenceExpiry} onChange={s.setDrivingLicenceExpiry} />
        <DocumentField title={tr("Vehicle licence", "رخصة المركبة")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={s.vehicleLicenceDoc} onChoose={() => chooseDocument(s.setVehicleLicenceDoc, showNotice, tr)} />
        <ExpiryField label={tr("Vehicle licence expires on", "تنتهي رخصة المركبة في")} value={s.vehicleLicenceExpiry} onChange={s.setVehicleLicenceExpiry} />
        <DocumentField title={tr("Insurance", "التأمين")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={s.insuranceDoc} onChoose={() => chooseDocument(s.setInsuranceDoc, showNotice, tr)} />
      </Card>
      <TermsRow accepted={s.termsAccepted} onToggle={() => s.setTermsAccepted((accepted) => !accepted)} />
      <Button title={tr("Send application", "إرسال الطلب")} onPress={submit} disabled={busy} />
      {onCancel ? <Button title={tr("Cancel", "إلغاء")} secondary onPress={onCancel} disabled={busy} /> : null}
    </>
  );
}

/** Renewed licences (UC-ER-18): one or both, each with its new expiry date. Kept in the screen, not in the app state. */
export function RenewalForm({ onSent, onCancel }: { onSent: (profile: DriverProfile) => void; onCancel: () => void }) {
  const { tr } = useLocale();
  const { showNotice } = useNavigation();
  const { refreshMe } = useSession();
  const [drivingLicence, setDrivingLicence] = useState<ChosenDocument | null>(null);
  const [drivingExpiry, setDrivingExpiry] = useState<Date | null>(null);
  const [vehicleLicence, setVehicleLicence] = useState<ChosenDocument | null>(null);
  const [vehicleExpiry, setVehicleExpiry] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const check = validateRenewal({ drivingLicence, drivingLicenceExpiry: drivingExpiry, vehicleLicence, vehicleLicenceExpiry: vehicleExpiry, today: new Date() });
    if (!check.ok) {
      showNotice(problemText(check.reason, tr));
      return;
    }
    setBusy(true);
    try {
      const profile = await renewDocuments({
        ...(drivingLicence && drivingExpiry ? { drivingLicence: { upload: drivingLicence, expiry: toDateOnly(drivingExpiry) } } : {}),
        ...(vehicleLicence && vehicleExpiry ? { vehicleLicence: { upload: vehicleLicence, expiry: toDateOnly(vehicleExpiry) } } : {}),
      });
      onSent(profile);
      showNotice(tr("Renewed documents sent. An administrator will review them.", "تم إرسال الوثائق المجددة. سيراجعها المسؤول."));
      await refreshMe().catch(() => undefined);
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Notice>{tr("Send one or both renewed licences, each with its new expiry date.", "أرسل رخصة أو رخصتين مجددتين، كل واحدة مع تاريخ انتهائها الجديد.")}</Notice>
      <Card>
        <DocumentField title={tr("Driving licence", "رخصة القيادة")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={drivingLicence} onChoose={() => chooseDocument(setDrivingLicence, showNotice, tr)} />
        <ExpiryField label={tr("Driving licence expires on", "تنتهي رخصة القيادة في")} value={drivingExpiry} onChange={setDrivingExpiry} />
        <DocumentField title={tr("Vehicle licence", "رخصة المركبة")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={vehicleLicence} onChoose={() => chooseDocument(setVehicleLicence, showNotice, tr)} />
        <ExpiryField label={tr("Vehicle licence expires on", "تنتهي رخصة المركبة في")} value={vehicleExpiry} onChange={setVehicleExpiry} />
      </Card>
      <Button title={tr("Send renewed documents", "إرسال الوثائق المجددة")} onPress={submit} disabled={busy} />
      <Button title={tr("Cancel", "إلغاء")} secondary onPress={onCancel} disabled={busy} />
    </>
  );
}

/** A new vehicle (UC-ER-18): its details, the vehicle licence with its expiry date and the insurance. No new rides while it waits. */
export function VehicleChangeForm({ onSent, onCancel }: { onSent: (profile: DriverProfile) => void; onCancel: () => void }) {
  const { tr } = useLocale();
  const { showNotice } = useNavigation();
  const { refreshMe } = useSession();
  const [plateNumber, setPlateNumber] = useState("");
  const [vehicleModel, setVehicleModel] = useState("");
  const [vehicleColor, setVehicleColor] = useState("");
  const [vehicleSeats, setVehicleSeats] = useState("");
  const [vehicleType, setVehicleType] = useState<VehicleType>("Electric");
  const [vehicleLicence, setVehicleLicence] = useState<ChosenDocument | null>(null);
  const [vehicleExpiry, setVehicleExpiry] = useState<Date | null>(null);
  const [insurance, setInsurance] = useState<ChosenDocument | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const check = validateVehicleChange({ plateNumber, vehicleModel, vehicleColor, vehicleSeats, vehicleLicence, vehicleLicenceExpiry: vehicleExpiry, insurance, today: new Date() });
    if (!check.ok) {
      showNotice(problemText(check.reason, tr));
      return;
    }
    setBusy(true);
    try {
      const profile = await changeVehicle({
        vehicle: vehicleInput({ plateNumber, vehicleModel, vehicleColor, vehicleSeats, vehicleType }),
        vehicleLicence: vehicleLicence as ChosenDocument,
        vehicleLicenceExpiry: toDateOnly(vehicleExpiry as Date),
        insurance: insurance as ChosenDocument,
      });
      onSent(profile);
      showNotice(tr("Vehicle change sent. An administrator will review it.", "تم إرسال تغيير المركبة. سيراجعه المسؤول."));
      await refreshMe().catch(() => undefined);
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Notice>{tr("Until the change is approved, your current vehicle stays registered and you cannot offer new rides.", "إلى أن تتم الموافقة على التغيير تبقى مركبتك الحالية مسجّلة ولا يمكنك عرض رحلات جديدة.")}</Notice>
      <Card>
        <Txt size={18} weight="800" color="accent">{tr("New vehicle", "المركبة الجديدة")}</Txt>
        <VehicleFields
          values={{ plateNumber, vehicleModel, vehicleColor, vehicleSeats, vehicleType }}
          setters={{ setPlateNumber, setVehicleModel, setVehicleColor, setVehicleSeats, setVehicleType }}
        />
      </Card>
      <Card>
        <DocumentField title={tr("Vehicle licence", "رخصة المركبة")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={vehicleLicence} onChoose={() => chooseDocument(setVehicleLicence, showNotice, tr)} />
        <ExpiryField label={tr("Vehicle licence expires on", "تنتهي رخصة المركبة في")} value={vehicleExpiry} onChange={setVehicleExpiry} />
        <DocumentField title={tr("Insurance", "التأمين")} hint={tr("A photo or a PDF", "صورة أو ملف PDF")} document={insurance} onChoose={() => chooseDocument(setInsurance, showNotice, tr)} />
      </Card>
      <Button title={tr("Send vehicle change", "إرسال تغيير المركبة")} onPress={submit} disabled={busy} />
      <Button title={tr("Cancel", "إلغاء")} secondary onPress={onCancel} disabled={busy} />
    </>
  );
}
