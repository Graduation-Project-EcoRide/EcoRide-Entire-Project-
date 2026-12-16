/**
 * Section J: Startup and stability. NOT automatable in Jest (no device, no
 * native startup, no OS lifecycle, no soft keyboard). Listed as `todo` so the
 * checklist IDs stay visible in every test run.
 */
import { describe, it } from "@jest/globals";

describe("J. Startup and stability (manual)", () => {
  it.todo("J1: cold start - no crash, icons appear (note late pop-in) - manual, Amr checks on device");
  it.todo("J2: background the app and return - state preserved - manual, Amr checks on device");
  it.todo("J3: focus fields in the lower half of each form - field stays visible above the keyboard - manual, Amr checks on device");
});
