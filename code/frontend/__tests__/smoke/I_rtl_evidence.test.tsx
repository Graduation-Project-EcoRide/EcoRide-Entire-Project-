/**
 * Section I: RTL layout.
 *
 * !! EVIDENCE ONLY - NOT A VISUAL CHECK !!
 * Jest has no layout engine, so nothing here can tell how a screen actually
 * LOOKS. The tests below only inspect the style props the app puts on elements
 * in Arabic mode.
 *
 * History (DI-05): the app used to put `direction: "rtl"` on every scroll
 * container AND a manual `flexDirection: "row-reverse"` on rows inside it, which
 * mirrors those rows twice. Amr confirmed the double flip on an iPhone (I3, I4,
 * I5, I6, I8). Phase 2C-pre removed `direction: "rtl"` (option A), so rows now
 * flip once, through the manual `row-reverse`. These tests pin that state:
 * no element above any screen content has `direction: "rtl"`.
 * Whether it LOOKS right is for Amr to judge on a device (checklist I1-I10),
 * which is why those items are `todo` here.
 */
import { describe, expect, it } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { ancestorStyles, login, makeTr, openTab, press, startApp } from "../helpers";

const ar = makeTr("ar");
const en = makeTr("en");

function flags(el: Parameters<typeof ancestorStyles>[0]) {
  const styles = ancestorStyles(el);
  return {
    rowReverse: styles.some((s) => s.flexDirection === "row-reverse"),
    directionRtl: styles.some((s) => s.direction === "rtl"),
    alignFlexEnd: styles.some((s) => s.alignItems === "flex-end"),
  };
}

describe("I. RTL style-prop evidence (evidence only - not a visual check)", () => {
  it("I-evidence-1: app header (outside the scroll area) has row-reverse but NO direction:rtl", async () => {
    await startApp("ar");
    await login(ar);
    const f = flags(screen.getByText("EcoRide"));
    expect(f.rowReverse).toBe(true);
    expect(f.directionRtl).toBe(false);
  });

  it("I-evidence-2: tab bar (outside the scroll area) has row-reverse but NO direction:rtl", async () => {
    await startApp("ar");
    await login(ar);
    const f = flags(screen.getByRole("tab", { name: ar("Home", "الرئيسية") }));
    expect(f.rowReverse).toBe(true);
    expect(f.directionRtl).toBe(false);
  });

  it("I-evidence-3: Home's Find a ride row (inside the scroll area) has row-reverse and NO direction:rtl (flips once)", async () => {
    await startApp("ar");
    await login(ar);
    const f = flags(screen.getByText("الانطلاق والوجهة واليوم"));
    expect(f.rowReverse).toBe(true);
    expect(f.directionRtl).toBe(false);
  });

  it("I-evidence-4: Settings row (inside the scroll area) has row-reverse and NO direction:rtl (flips once)", async () => {
    await startApp("ar");
    await login(ar);
    await openTab(ar("Settings", "الإعدادات"));
    const f = flags(screen.getByText("اللغة"));
    expect(f.rowReverse).toBe(true);
    expect(f.directionRtl).toBe(false);
  });

  it("I-evidence-5: auth header has alignItems:flex-end and NO direction:rtl (so flex-end is the right edge)", async () => {
    await startApp("ar");
    await press("إنشاء حساب");
    const f = flags(screen.getByText("أنشئ حسابك"));
    expect(f.directionRtl).toBe(false);
    expect(f.alignFlexEnd).toBe(true);
  });

  it("I-evidence-6 (English control): Home's Find a ride row has neither row-reverse nor direction:rtl", async () => {
    await startApp("en");
    await login(en);
    const f = flags(screen.getByText("Pick-up, drop-off and day"));
    expect(f.rowReverse).toBe(false);
    expect(f.directionRtl).toBe(false);
  });

  // ---- Manual: needs a real device/emulator and human judgement ------------
  it.todo("I1: header back arrow on the right, bell on the left - manual, Amr checks on device");
  it.todo("I2: tab bar order (Home rightmost) - manual, Amr checks on device");
  it.todo("I3: Home's Find a ride row mirrored once - manual, Amr checks on device");
  it.todo("I4: ride card avatar right / chip left - manual, Amr checks on device");
  it.todo("I5: settings row icon right / chevron left - manual, Amr checks on device");
  it.todo("I6: auth header title and back arrow on the right - manual, Amr checks on device");
  it.todo("I7: form fields right-aligned - manual, Amr checks on device");
  it.todo("I8: info rows and button rows mirrored once - manual, Amr checks on device");
  it.todo("I9: Arabic text in rows without the rtl prop right-aligned - manual, Amr checks on device");
  it.todo("I10: chat bubbles mine-left / other-right in Arabic - manual, Amr checks on device");
});
