import type { WalletTransaction } from "../api/wallet";
import type { IconName } from "../types";

type Tr = (en: string, ar: string) => string;

/** The title of a ledger row, by its type and by whether the money came in or went out. */
export function transactionTitle(item: Pick<WalletTransaction, "type" | "amount">, tr: Tr): string {
  const incoming = !item.amount.startsWith("-");
  switch (item.type) {
    case "topup":
      return tr("Wallet top-up", "شحن المحفظة");
    case "withdrawal":
      return tr("Withdrawal", "سحب");
    case "fare":
      return incoming ? tr("Fare received", "أجرة مستلمة") : tr("Ride fare", "أجرة رحلة");
    case "deposit_forfeit":
      return incoming ? tr("Deposit received", "عربون مستلم") : tr("Deposit forfeited", "عربون مخصوم");
    case "compensation":
      return incoming ? tr("Compensation received", "تعويض مستلم") : tr("Compensation paid", "تعويض مدفوع");
    case "commission":
      return tr("Commission", "عمولة");
    case "debt_recovery":
      return incoming ? tr("Unpaid fare recovered", "استرداد أجرة غير مدفوعة") : tr("Debt settled", "تسوية دين");
    case "reversal":
      return tr("Correction by EcoRide", "تصحيح من EcoRide");
  }
}

export function transactionIcon(type: WalletTransaction["type"]): IconName {
  switch (type) {
    case "topup":
      return "add-circle-outline";
    case "withdrawal":
      return "arrow-up-circle-outline";
    case "fare":
    case "commission":
      return "car-outline";
    case "reversal":
      return "refresh-outline";
    default:
      return "swap-horizontal-outline";
  }
}
