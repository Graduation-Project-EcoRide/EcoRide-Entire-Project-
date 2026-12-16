/** The wallet (backend phase B11, FR03, UC-21): balances, the ledger, CliQ top-ups and withdrawals. */
import { File } from "expo-file-system";
import { apiRequest } from "./client";
import type { components } from "./generated/schema";

export type WalletSummary = components["schemas"]["WalletSummary"];
export type WalletTransaction = components["schemas"]["WalletTransaction"];

export async function getWallet(): Promise<WalletSummary> {
  return (await apiRequest("get", "/wallet")).data;
}

/** One page of the ledger, newest first. */
export async function listTransactions(page: number): Promise<{ items: WalletTransaction[]; hasMore: boolean }> {
  const answer = await apiRequest("get", "/wallet/transactions", { query: { page, pageSize: 20 } });
  return { items: answer.data, hasMore: answer.meta.hasMore };
}

/**
 * Asks Finance to add money sent by CliQ: the amount, the CliQ reference, when it was sent and a screenshot (a file://
 * address, sent as a `File`). The request is pending until Finance decides.
 */
export async function requestTopup(input: { amount: string; cliqReference: string; transferAt: Date; proofUri: string }): Promise<WalletTransaction> {
  const form = new FormData();
  form.append("amount", input.amount);
  form.append("cliqReference", input.cliqReference);
  form.append("transferAt", input.transferAt.toISOString());
  form.append("proof", new File(input.proofUri) as unknown as Blob);
  return (await apiRequest("post", "/wallet/topups", { form })).data;
}

/** Asks Finance to send money to a CliQ alias; the amount is held at once. `warning` is set for a driver left under the minimum. */
export async function requestWithdrawal(input: { amount: string; payoutName: string; payoutAlias: string }) {
  return (await apiRequest("post", "/wallet/withdrawals", { body: input })).data;
}
