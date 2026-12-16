import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { getMe } from "../../api/auth";
import { errorMessage } from "../../api/errors";
import { removePhoto, updateName, uploadPhoto } from "../../api/me";
import { Button, Card, Field, PageScroll, Txt } from "../../components/primitives";
import { InfoRow } from "../../components/shared";
import { UserPhoto } from "../../components/UserPhoto";
import { imageRefusal, pickImage } from "../../components/pickFile";
import { MAX_NAME_LENGTH } from "../../constants";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useSession } from "../../state/SessionContext";
import { getInitials } from "../../utils";
import { validateFullName } from "../../validation";

type Rating = { average: number | null; count: number };

function LabelValue({ label, value }: { label: string; value: string }) {
  return (
    <InfoRow>
      <Txt size={13} color={palette.muted}>{label}</Txt>
      <Txt size={14} weight="700">{value}</Txt>
    </InfoRow>
  );
}

export function ProfileScreen() {
  const { rtl, tr } = useLocale();
  const { go, showNotice } = useNavigation();
  const { me, userName, phone, photoVersion, bumpPhotoVersion, setUser } = useSession();
  const { nameDraft, setNameDraft } = useAppState();
  const [busy, setBusy] = useState(false);
  const name = nameDraft ?? userName;
  const canSave = !busy && name.trim() !== userName && validateFullName(name).ok;

  const refreshUser = async () => setUser(await getMe());

  const ratingText = (rating: Rating | undefined) =>
    rating && rating.count > 0 && rating.average !== null
      ? tr(`★ ${rating.average.toFixed(1)} · ${rating.count} ${rating.count === 1 ? "rating" : "ratings"}`, `★ ${rating.average.toFixed(1)} · ${rating.count} تقييم`)
      : tr("No ratings yet", "لا توجد تقييمات بعد");

  const choosePhoto = async () => {
    const picked = await pickImage({ crop: true });
    if (!picked) return;
    if ("refused" in picked) {
      showNotice(imageRefusal(picked.refused, tr));
      return;
    }
    setBusy(true);
    try {
      await uploadPhoto(picked.uri);
      bumpPhotoVersion();
      await refreshUser();
      showNotice(tr("Profile photo updated.", "تم تحديث الصورة الشخصية."));
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  const deletePhoto = async () => {
    setBusy(true);
    try {
      await removePhoto();
      bumpPhotoVersion();
      await refreshUser();
      showNotice(tr("Profile photo removed.", "تمت إزالة الصورة الشخصية."));
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  const saveName = async () => {
    setBusy(true);
    try {
      setUser(await updateName(name.trim()));
      setNameDraft(null);
      showNotice(tr("Profile updated.", "تم تحديث الملف الشخصي."));
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageScroll>
      <Card>
        <View style={[styles.photoRow, rtl && { flexDirection: "row-reverse" }]}>
          <UserPhoto photoUrl={me?.photoUrl} initials={getInitials(userName, 2)} size={66} version={photoVersion} />
          <View style={{ flex: 1 }}>
            <Txt size={16} weight="700">{tr("Profile photo", "الصورة الشخصية")}</Txt>
            <Txt size={12} color={palette.muted}>{tr("JPEG or PNG, up to 5 MB", "JPEG أو PNG، حتى 5 ميغابايت")}</Txt>
          </View>
          <View style={styles.photoActions}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={choosePhoto}>
              <Txt size={13} weight="700" color="accent">{me?.photoUrl ? tr("Change", "تغيير") : tr("Add", "إضافة")}</Txt>
            </Pressable>
            {me?.photoUrl ? (
              <Pressable accessibilityRole="button" disabled={busy} onPress={deletePhoto}>
                <Txt size={13} weight="700" color={palette.danger}>{tr("Remove", "إزالة")}</Txt>
              </Pressable>
            ) : null}
          </View>
        </View>
        <Field
          label={tr("Full name", "الاسم الكامل")}
          value={name}
          onChangeText={setNameDraft}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="name"
        />
        <Button title={tr("Save", "حفظ")} onPress={saveName} disabled={!canSave} />
      </Card>
      <Card>
        <LabelValue label={tr("Phone number", "رقم الهاتف")} value={phone} />
        <Button title={tr("Change phone number", "تغيير رقم الهاتف")} secondary onPress={() => go("changePhone")} />
      </Card>
      <Card>
        <Txt size={16} weight="700" color="accent">{tr("Ratings", "التقييمات")}</Txt>
        <LabelValue label={tr("As a passenger", "كراكب")} value={ratingText(me?.rating.asPassenger)} />
        {me?.driver ? <LabelValue label={tr("As a driver", "كسائق")} value={ratingText(me.rating.asDriver)} /> : null}
      </Card>
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  photoActions: {
    gap: 10,
    alignItems: "flex-end",
  },
});
