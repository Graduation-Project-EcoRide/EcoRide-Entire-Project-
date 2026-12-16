/**
 * First letter of each space-separated part of `name`, optionally limited to the
 * first `maxParts` parts. Behavior intentionally matches the three inline
 * expressions it replaced: an empty part contributes nothing, and with no
 * `maxParts` every part counts (so a three-word name gives three letters).
 */
export function getInitials(name: string, maxParts?: number): string {
  const letters = name.split(" ").map((part) => part[0]);
  return (maxParts === undefined ? letters : letters.slice(0, maxParts)).join("");
}

/**
 * The hour (0-23) in Jordan at `now`. Intl knows the time zone; if this runtime has no time-zone data, the fixed
 * UTC+3 offset is used (Jordan stopped changing its clock in 2022).
 */
function jordanHour(now: Date): number {
  try {
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Amman", hour: "numeric", hourCycle: "h23" }).format(now));
    if (Number.isFinite(hour)) return hour % 24;
  } catch {
    // no time-zone data: fall through to the fixed offset
  }
  return (now.getUTCHours() + 3) % 24;
}

/** Which greeting fits the Jordan time of day: morning before 12:00, afternoon before 18:00, evening after. */
export function greetingPeriod(now: Date): "morning" | "afternoon" | "evening" {
  const hour = jordanHour(now);
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}
