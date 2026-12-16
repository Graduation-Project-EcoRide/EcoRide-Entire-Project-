/**
 * Live, integration Phase 4: the wallet calls (src/api/wallet.ts) against the real backend. Users are registered here
 * so each test starts from an empty wallet. The top-up is sent as a form with a Blob (Node has no phone file system).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import * as auth from "../src/api/auth";
import { ApiError, apiRequest, setAuthToken } from "../src/api/client";
import { getWallet, listTransactions, requestWithdrawal } from "../src/api/wallet";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = {
  baseUrl: string;
  otp: { lastCode: (phone: string) => string | null };
  post: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: unknown } }>;
  stop: () => Promise<void>;
};
// The backend's helpers (CommonJS, outside this project): loaded at run time, not bundled.
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  adminLogin: (stack: Stack, username: string) => Promise<string>;
  PNG: Buffer;
};

let stack: Stack;
let counter = 0;
let referenceCounter = 0;

async function newUser() {
  const mobile = `07912304${String(++counter).padStart(2, "0")}`;
  await auth.register("Wallet Tester", mobile, "Passw0rd1");
  const code = stack.otp.lastCode(`+962${mobile.slice(1)}`);
  if (!code) throw new Error("no code was sent");
  const session = await auth.verifyRegistration(mobile, code);
  setAuthToken(session.token);
  return session;
}

function topupForm(overrides: { amount?: string; reference?: string; transferAt?: string; bytes?: Buffer } = {}) {
  const form = new FormData();
  form.append("amount", overrides.amount ?? "5.00");
  form.append("cliqReference", overrides.reference ?? `LIVE-P4-${++referenceCounter}`);
  form.append("transferAt", overrides.transferAt ?? new Date(Date.now() - 3600_000).toISOString());
  form.append("proof", new Blob([new Uint8Array(overrides.bytes ?? e2e.PNG)], { type: "image/png" }), "proof.png");
  return form;
}

const submitTopup = async (form = topupForm()) => (await apiRequest("post", "/wallet/topups", { form })).data;

async function refused(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("the request was not refused");
}

async function eventually<T>(take: () => T | undefined): Promise<T> {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const value = take();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting for the server");
}

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
});

afterEach(() => {
  disconnectSocket();
  setAuthToken(null);
});

afterAll(async () => {
  await stack?.stop();
});

describe("live: the wallet (Phase 4)", () => {
  it("a new user has an empty wallet and an empty ledger", async () => {
    await newUser();
    const wallet = await getWallet();
    expect(wallet).toMatchObject({ balance: "0.00", held: "0.00", available: "0.00", withdrawable: "0.00" });
    expect((await listTransactions(1)).items).toEqual([]);
  });

  it("a top-up is pending until Finance approves it; the balance then rises and TOPUP_APPROVED arrives", async () => {
    const session = await newUser();
    connectSocket(session.token);
    await eventually(() => (getSocket()?.connected ? true : undefined));
    const received: { type: string; params: { amount?: string } }[] = [];
    getSocket()?.on("notification", (note: { type: string; params: { amount?: string } }) => received.push(note));

    const row = await submitTopup(topupForm({ amount: "5", reference: "LIVE-P4-APPROVE" }));
    expect(row).toMatchObject({ type: "topup", amount: "5.00", status: "pending", cliqReference: "LIVE-P4-APPROVE" });
    expect((await getWallet()).balance).toBe("0.00");
    expect((await listTransactions(1)).items[0]).toMatchObject({ id: row.id, status: "pending" });

    const finance = await e2e.adminLogin(stack, "finance");
    expect((await stack.post(finance, `/admin/finance/topups/${row.id}/approve`, {})).status).toBe(200);
    const note = await eventually(() => received.find((item) => item.type === "TOPUP_APPROVED"));
    expect(note.params.amount).toBe("5.00");
    const wallet = await getWallet();
    expect(wallet).toMatchObject({ balance: "5.00", available: "5.00" });
    expect((await listTransactions(1)).items[0]).toMatchObject({ id: row.id, status: "completed" });
  });

  it("the same reference again is refused while the first is pending or approved; a rejected one may be sent again", async () => {
    await newUser();
    const first = await submitTopup(topupForm({ reference: "LIVE-P4-DUP" }));
    expect((await refused(submitTopup(topupForm({ reference: "LIVE-P4-DUP" })))).code).toBe("CLIQ_REFERENCE_USED");
    const finance = await e2e.adminLogin(stack, "finance");
    await stack.post(finance, `/admin/finance/topups/${first.id}/reject`, { reasonCode: "PROOF_UNCLEAR" });
    const again = await submitTopup(topupForm({ reference: "LIVE-P4-DUP" }));
    expect(again.status).toBe("pending");
    const items = (await listTransactions(1)).items;
    expect(items.find((item) => item.id === first.id)).toMatchObject({ status: "rejected", note: "PROOF_UNCLEAR" });
  });

  it("refuses a transfer time in the future and a file that is not a JPEG or PNG", async () => {
    await newUser();
    const future = new Date(Date.now() + 3600_000).toISOString();
    expect((await refused(submitTopup(topupForm({ transferAt: future })))).code).toBe("TRANSFER_TIME_IN_FUTURE");
    const notAnImage = await refused(submitTopup(topupForm({ bytes: Buffer.from("not an image") })));
    expect([notAnImage.status, notAnImage.code]).toEqual([415, "UNSUPPORTED_FILE_TYPE"]);
  });

  it("a withdrawal that leaves 0.50 is refused; the whole balance is allowed and held (F52)", async () => {
    await newUser();
    const finance = await e2e.adminLogin(stack, "finance");
    const row = await submitTopup(topupForm({ amount: "5" }));
    await stack.post(finance, `/admin/finance/topups/${row.id}/approve`, {});
    const input = { payoutName: "Omar Khaled Ahmad Nasser", payoutAlias: "omar.n" };
    expect((await refused(requestWithdrawal({ amount: "4.50", ...input }))).code).toBe("MIN_BALANCE_MUST_REMAIN");
    expect((await refused(requestWithdrawal({ amount: "6.00", ...input }))).code).toBe("AMOUNT_EXCEEDS_WITHDRAWABLE");
    const withdrawal = await requestWithdrawal({ amount: "5.00", ...input });
    expect(withdrawal).toMatchObject({ type: "withdrawal", amount: "-5.00", status: "pending" });
    expect(await getWallet()).toMatchObject({ balance: "5.00", held: "5.00", available: "0.00" });
  });

  it("a withdrawal needs the full legal name (four names)", async () => {
    await newUser();
    const error = await refused(requestWithdrawal({ amount: "1.00", payoutName: "Omar Nasser", payoutAlias: "omar.n" }));
    expect([error.status, error.code]).toEqual([422, "VALIDATION_FAILED"]);
  });

  it("the ledger pages: 20 rows a page, newest first", async () => {
    await newUser();
    for (let i = 0; i < 21; i++) await submitTopup();
    const first = await listTransactions(1);
    expect(first.items).toHaveLength(20);
    expect(first.hasMore).toBe(true);
    const second = await listTransactions(2);
    expect(second.items).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    expect(first.items[0]?.id).toBeGreaterThan(first.items[19]?.id ?? 0);
  });
});
