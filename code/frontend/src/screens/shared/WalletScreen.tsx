import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatMoney, formatSignedMoney } from "../../api/format";
import { reasonText } from "../../api/reasons";
import { requestTopup, requestWithdrawal } from "../../api/wallet";
import { Button, Card, Chip, Field, Notice, PageScroll, SectionTitle, Txt } from "../../components/primitives";
import { DateTimeField } from "../../components/DateTimeField";
import { imageRefusal, pickImage } from "../../components/pickFile";
import { AppIcon, UploadBox, WalletCard } from "../../components/shared";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { transactionIcon, transactionTitle } from "../../wallet/transactionText";
import { useLedger } from "../../wallet/useLedger";
import { useWallet } from "../../wallet/useWallet";
import { amountToCents, validateTopUp, validateWithdrawal } from "../../validation";

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <Txt size={12} color={palette.onGreen}>{label}</Txt>
      <Txt size={13} weight="700" color={palette.white}>{value}</Txt>
    </View>
  );
}

export function WalletScreen() {
  const { tr, rtl } = useLocale();
  const { showNotice, clearNotice } = useNavigation();
  const {
    topUpAmount, setTopUpAmount, cliqReference, setCliqReference, transferAt, setTransferAt, topUpProofUri, setTopUpProofUri,
    withdrawAmount, setWithdrawAmount, payoutName, setPayoutName, payoutAlias, setPayoutAlias,
  } = useAppState();
  const { wallet, error: walletError, reload: reloadWallet } = useWallet();
  const ledger = useLedger();
  const [withdrawing, setWithdrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const negative = wallet?.balance.startsWith("-") ?? false;
  const money = (amount: string) => formatMoney(amount, tr);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([reloadWallet(), ledger.reload()]);
    setRefreshing(false);
  };

  const chooseProof = async () => {
    const picked = await pickImage({ crop: false });
    if (!picked) return;
    if ("refused" in picked) showNotice(imageRefusal(picked.refused, tr));
    else {
      setTopUpProofUri(picked.uri);
      clearNotice();
    }
  };

  const sendTopUp = async () => {
    const check = validateTopUp({ amount: topUpAmount, cliqReference, transferAt, proofUri: topUpProofUri, now: new Date() });
    if (!check.ok) {
      showNotice(
        check.reason === "amount"
          ? tr("Enter an amount from 1.00 to 500.00 JOD, with at most 2 decimals.", "أدخل مبلغاً من 1.00 إلى 500.00 دينار، بحد أقصى خانتين عشريتين.")
          : check.reason === "reference"
            ? tr("Enter the CliQ reference: letters, digits and \"-\", up to 50 characters.", "أدخل مرجع كليك: أحرف وأرقام وعلامة \"-\"، حتى 50 حرفاً.")
            : check.reason === "time"
              ? tr("Choose when you sent the transfer (not in the future).", "اختر وقت إرسال التحويل (ليس في المستقبل).")
              : tr("Add a screenshot of the transfer.", "أضف لقطة شاشة للتحويل."),
      );
      return;
    }
    const cents = amountToCents(topUpAmount) ?? 0;
    setBusy(true);
    try {
      await requestTopup({
        amount: (cents / 100).toFixed(2),
        cliqReference: cliqReference.trim(),
        transferAt: transferAt as Date,
        proofUri: topUpProofUri as string,
      });
      setTopUpAmount("");
      setCliqReference("");
      setTransferAt(null);
      setTopUpProofUri(null);
      showNotice(tr("Top-up request sent. It is waiting for review.", "تم إرسال طلب الشحن وهو بانتظار المراجعة."));
      await ledger.reload();
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  const sendWithdrawal = async () => {
    const check = validateWithdrawal({ amount: withdrawAmount, payoutName, payoutAlias });
    if (!check.ok) {
      showNotice(
        check.reason === "amount"
          ? tr("Enter the amount to withdraw, with at most 2 decimals.", "أدخل المبلغ المراد سحبه، بحد أقصى خانتين عشريتين.")
          : check.reason === "name"
            ? tr("Enter your full legal name (four names).", "أدخل اسمك القانوني الكامل (أربعة أسماء).")
            : tr("Enter your CliQ alias.", "أدخل اسم كليك المستعار."),
      );
      return;
    }
    const cents = amountToCents(withdrawAmount) ?? 0;
    setBusy(true);
    try {
      const sent = await requestWithdrawal({ amount: (cents / 100).toFixed(2), payoutName: payoutName.trim(), payoutAlias: payoutAlias.trim() });
      setWithdrawAmount("");
      setPayoutName("");
      setPayoutAlias("");
      setWithdrawing(false);
      const heldText = tr("Withdrawal request sent. The amount is held until Finance sends it.", "تم إرسال طلب السحب. المبلغ محجوز إلى أن ترسله الإدارة المالية.");
      showNotice(
        sent.warning === "BELOW_DRIVER_MINIMUM" && wallet
          ? `${heldText} ${tr(`Your balance is now under the driver minimum of ${money(wallet.driverMinBalance)}: top up before you offer a ride.`, `رصيدك الآن أقل من الحد الأدنى للسائق (${money(wallet.driverMinBalance)}): اشحن محفظتك قبل عرض رحلة.`)}`
          : heldText,
      );
      await Promise.all([reloadWallet(), ledger.reload()]);
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageScroll onRefresh={refresh} refreshing={refreshing}>
      <WalletCard>
        <Txt size={12} weight="600" color={palette.onGreen}>{tr("AVAILABLE BALANCE", "الرصيد المتاح")}</Txt>
        <Txt size={34} weight="800" color={palette.white}>{wallet ? money(wallet.available) : "—"}</Txt>
        {wallet ? (
          <>
            <Detail label={tr("Balance", "الرصيد")} value={money(wallet.balance)} />
            <Detail label={tr("On hold", "محجوز")} value={money(wallet.held)} />
            <Detail label={tr("You can withdraw", "يمكنك سحب")} value={money(wallet.withdrawable)} />
          </>
        ) : null}
        <Button title={tr("Request withdrawal", "طلب سحب")} secondary onPress={() => setWithdrawing((open) => !open)} />
      </WalletCard>
      {walletError && !wallet ? <Notice>{errorMessage(walletError, tr)}</Notice> : null}
      {negative ? <Notice>{tr("Your balance is negative. Top up to settle it; the money goes to the drivers you owe first.", "رصيدك سالب. اشحن محفظتك لتسويته؛ يذهب المبلغ أولاً إلى السائقين المستحقين.")}</Notice> : null}

      {withdrawing ? (
        <Card>
          <SectionTitle title={tr("Request a withdrawal", "طلب سحب")} />
          <Field
            label={tr("Amount to withdraw (JOD)", "المبلغ المراد سحبه (دينار)")}
            placeholder="10.00"
            keyboardType="decimal-pad"
            value={withdrawAmount}
            onChangeText={setWithdrawAmount}
          />
          <Field label={tr("Full legal name (four names)", "الاسم القانوني الكامل (أربعة أسماء)")} value={payoutName} onChangeText={setPayoutName} maxLength={150} />
          <Field label={tr("Your CliQ alias", "اسم كليك المستعار")} value={payoutAlias} onChangeText={setPayoutAlias} autoCapitalize="none" maxLength={50} />
          <Button title={tr("Send withdrawal request", "إرسال طلب السحب")} onPress={sendWithdrawal} disabled={busy} />
          <Notice>{tr("The amount is held at once and sent to your CliQ account after Finance checks it. At least 1.00 JOD must stay in your wallet, unless you withdraw your whole available balance.", "يُحجز المبلغ فوراً ويُرسل إلى حسابك في كليك بعد مراجعة الإدارة المالية. يجب أن يبقى 1.00 دينار على الأقل في المحفظة، إلا إذا سحبت كامل رصيدك المتاح.")}</Notice>
        </Card>
      ) : null}

      <Card>
        <SectionTitle title={tr("Request a CliQ top-up", "طلب شحن عبر كليك")} />
        <Field
          label={tr("Amount (JOD)", "المبلغ (دينار)")}
          placeholder="10.00"
          keyboardType="decimal-pad"
          value={topUpAmount}
          onChangeText={setTopUpAmount}
        />
        <Field
          label={tr("CliQ reference number", "رقم مرجع كليك")}
          placeholder="CQ-123456"
          autoCapitalize="characters"
          value={cliqReference}
          onChangeText={setCliqReference}
          maxLength={50}
        />
        <DateTimeField
          label={tr("When you sent the transfer", "وقت إرسال التحويل")}
          placeholder={tr("Choose date and time", "اختر التاريخ والوقت")}
          value={transferAt}
          onChange={setTransferAt}
          maximumDate={new Date()}
        />
        <UploadBox onPress={chooseProof}>
          <AppIcon name="cloud-upload-outline" size={23} />
          <View style={{ flex: 1 }}>
            <Txt size={14} weight="700">{topUpProofUri ? tr("Transfer screenshot added", "تمت إضافة لقطة التحويل") : tr("Add transfer evidence", "إضافة إثبات التحويل")}</Txt>
            <Txt size={12} color={palette.muted}>{tr("A screenshot of the CliQ transfer (JPEG or PNG)", "لقطة شاشة لتحويل كليك (JPEG أو PNG)")}</Txt>
          </View>
        </UploadBox>
        <Button title={tr("Send top-up request", "إرسال طلب الشحن")} onPress={sendTopUp} disabled={busy} />
        <Notice>{tr("Finance reviews every top-up by hand. The money reaches your wallet after they approve it.", "تراجع الإدارة المالية كل طلب شحن يدوياً. يصل المبلغ إلى محفظتك بعد موافقتها.")}</Notice>
      </Card>

      <SectionTitle title={tr("Recent activity", "النشاط الأخير")} />
      {ledger.error && ledger.items.length === 0 ? <Notice>{errorMessage(ledger.error, tr)}</Notice> : null}
      {!ledger.loading && ledger.items.length === 0 && !ledger.error ? (
        <Card><Txt size={13} color={palette.muted}>{tr("No activity yet.", "لا يوجد نشاط بعد.")}</Txt></Card>
      ) : null}
      {ledger.items.map((item) => {
        const incoming = !item.amount.startsWith("-");
        return (
          <Card key={item.id} style={styles.transactionCard}>
            <View style={[styles.transactionIcon, { backgroundColor: incoming ? palette.greenSoft : palette.surfaceSoft }]}>
              <AppIcon name={transactionIcon(item.type)} color={palette.green} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Txt size={14} weight="700">{transactionTitle(item, tr)}</Txt>
              <Txt size={12} color={palette.muted}>
                {formatDateTime(item.createdAt, rtl)}
                {item.cliqReference ? ` · ${item.cliqReference}` : ""}
              </Txt>
              {item.status === "pending" ? <Chip label={tr("Waiting for review", "بانتظار المراجعة")} tone="amber" /> : null}
              {item.status === "rejected" ? <Chip label={tr("Rejected", "مرفوض")} tone="gray" /> : null}
              {item.status === "rejected" && item.note ? <Txt size={12} color={palette.muted}>{reasonText(item.note, tr)}</Txt> : null}
            </View>
            <Txt size={13} weight="700" color={item.status === "rejected" ? palette.muted : incoming ? palette.green : palette.text}>
              {formatSignedMoney(item.amount, tr)}
            </Txt>
          </Card>
        );
      })}
      {ledger.hasMore ? <Button title={tr("Load more", "تحميل المزيد")} secondary onPress={ledger.loadMore} /> : null}
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  detail: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  transactionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  transactionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});
