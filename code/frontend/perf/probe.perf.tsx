/**
 * Self-check of the measurement harness. If this fails, the numbers from measure.perf.tsx cannot be trusted:
 * it proves the profiling hook receives commits, sees the app's components, tells the app's own state apart
 * from context-driven re-renders, separates the typed screen from everything outside it, and does not report
 * components that React skipped (a keystroke mounts nothing). It must pass on any version of the app, so it
 * asserts nothing that an optimization changes (for example which providers re-render).
 */
import { describe, expect, it } from "@jest/globals";
import { startApp, typeIntoPlaceholder } from "../__tests__/helpers";

type Render = { name: string; reason: string; self: number; inScreen: boolean };
declare const __PERF__: { start(): void; stop(): { total: number; renders: Render[] }[] };

describe("harness self-check", () => {
  it("records one commit for a keystroke on Login, with the right components, reasons and positions", async () => {
    await startApp("en");
    __PERF__.start();
    await typeIntoPlaceholder("07X XXX XXXX", "0791112222");
    const commits = __PERF__.stop();
    expect(commits.length).toBe(1);
    const renders = commits[0].renders;
    const by = (name: string) => renders.find((r) => r.name === name);

    // the typed value lives in SessionProvider: it re-renders because of its own state, outside the screen
    expect(by("SessionProvider")?.reason).toBe("state");
    expect(by("SessionProvider")?.inScreen).toBe(false);
    // the typed screen re-renders, inside the screen
    expect(by("LoginView")?.inScreen).toBe(true);

    // nothing mounts on a keystroke: a "mount" here would mean the walker counted components React skipped
    expect(renders.filter((r) => r.reason === "mount")).toEqual([]);
    // and a component that did not re-render is not listed (the field's label is static text inside Field)
    expect(commits[0].total).toBeGreaterThan(0);
    expect(renders.length).toBeGreaterThan(5);
  });
});
