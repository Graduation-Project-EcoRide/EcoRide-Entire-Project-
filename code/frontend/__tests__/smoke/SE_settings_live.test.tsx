/**
 * Section SE: the settings stay true without signing in again (F58, admin phase A7). The server is played by the fake socket.
 *
 * SE1  the public settings load after sign-in, and again when `settings:updated` arrives
 * SE2  they load again after the socket was lost and came back
 * SE3  signed out, nothing is read
 */
import { describe, expect, it } from "@jest/globals";
import { act } from "@testing-library/react-native";
import { login, makeTr, mockApi, mockSockets, renderApp, settle } from "../helpers";

const reads = () => mockApi.calls("GET /settings/public").length;

describe("SE. Live settings", () => {
  it("SE1: a settings:updated event makes the app read the public settings again", async () => {
    const t = makeTr("en");
    await renderApp();
    expect(reads()).toBe(0); // signed out: the server would refuse
    await login(t);
    const first = reads();
    expect(first).toBeGreaterThan(0);
    await act(async () => {
      mockSockets.last()?.deliver("settings:updated", { key: "rate_per_km_electric" });
    });
    await settle();
    expect(reads()).toBe(first + 1);
  });

  it("SE2: after the socket was lost and came back the settings are read again", async () => {
    const t = makeTr("en");
    await renderApp();
    await login(t);
    const before = reads();
    const socket = mockSockets.last();
    await act(async () => {
      socket?.deliver("connect"); // the first connection
      socket?.deliver("disconnect", "transport close");
      socket?.deliver("connect"); // back again
    });
    await settle();
    expect(reads()).toBeGreaterThan(before);
  });
});
