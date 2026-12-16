/**
 * The SOS request (UC-25, FR26). It is sent at once; without a connection (UC-25 4b) it is kept and sent again when the socket comes
 * back and every 15 seconds until it goes through. Plain module state, so leaving the screen does not lose it.
 */
import { ApiError } from "../api/client";
import { sendSos } from "../api/support";
import { onReconnect } from "../realtime/socket";

type Sos = { bookingId?: number; rideId?: number; lng?: number; lat?: number; occurredAt: string };

let pending: Sos | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let stopReconnect: (() => void) | null = null;

function clear() {
  pending = null;
  if (timer) clearInterval(timer);
  timer = null;
  stopReconnect?.();
  stopReconnect = null;
}

async function attempt(): Promise<"sent" | "queued"> {
  const sos = pending;
  if (!sos) return "sent";
  try {
    await sendSos(sos);
    clear();
    return "sent";
  } catch (error) {
    if (error instanceof ApiError && error.code === "NETWORK_ERROR") return "queued";
    clear(); // the server refused it (for example SOS_NOT_AVAILABLE): retrying would not help
    throw error;
  }
}

/** Sends the SOS. "queued" when there was no connection: it goes out by itself once there is one. */
export async function raiseSos(sos: Sos): Promise<"sent" | "queued"> {
  clear();
  pending = sos;
  const result = await attempt();
  if (result === "queued") {
    timer = setInterval(() => void attempt().catch(() => undefined), 15_000);
    stopReconnect = onReconnect(() => void attempt().catch(() => undefined));
  }
  return result;
}

/** For sign-out: a waiting SOS belongs to the session that raised it. */
export function dropPendingSos() {
  clear();
}
