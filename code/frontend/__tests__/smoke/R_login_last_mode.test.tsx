/**
 * Section R: sign-in opens the home of the last-used mode (spec UC-ER-02; DI-11, DI-29 closed in integration Phase 1).
 *
 * The backend remembers the mode (`user.lastMode`, sent with the login answer and by GET /me), so both a login
 * and a session restored at startup open Driver home for a driver and Home for a passenger.
 */
import { describe, expect, it } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import { user } from "../apiFixtures";
import { hasText, isAt, makeTr, mockApi, renderApp, signInAs } from "../helpers";

const t = makeTr("en");

describe("R. Sign-in opens the last-used mode", () => {
  it("R1: a login answer with lastMode driver opens Driver home", async () => {
    await renderApp();
    expect(isAt.login(t)).toBe(true);
    await signInAs(t, { lastMode: "driver" });
    expect(isAt.driverHome(t)).toBe(true);
    expect(isAt.home(t)).toBe(false);
  });

  it("R2: a login answer with lastMode passenger opens Home", async () => {
    await renderApp();
    await signInAs(t, { lastMode: "passenger" });
    expect(isAt.home(t)).toBe(true);
    expect(isAt.driverHome(t)).toBe(false);
  });

  it("R3: a stored session opens the home of its last mode at startup, without Login", async () => {
    await SecureStore.setItemAsync("ecoride.userToken", "stored-token");
    mockApi.on("GET /me", 200, { data: user({ lastMode: "driver" }) });
    await renderApp();
    expect(isAt.driverHome(t)).toBe(true);
    expect(mockApi.calls("GET /me")[0]?.headers.Authorization).toBe("Bearer stored-token");
  });

  it("R4: a stored session the backend refuses is forgotten; Login opens with a notice", async () => {
    await SecureStore.setItemAsync("ecoride.userToken", "revoked-token");
    mockApi.on("GET /me", 401, { error: { code: "UNAUTHENTICATED", message: "", details: null } });
    await renderApp();
    expect(isAt.login(t)).toBe(true);
    expect(hasText("Your session ended. Log in again.")).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBeNull();
  });

  it("R5: without a connection at startup, Login opens with a notice and the stored session is kept", async () => {
    await SecureStore.setItemAsync("ecoride.userToken", "stored-token");
    mockApi.offline("GET /me");
    await renderApp();
    expect(isAt.login(t)).toBe(true);
    expect(hasText("Cannot reach the EcoRide server. Check your connection and try again.")).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBe("stored-token");
  });
});
