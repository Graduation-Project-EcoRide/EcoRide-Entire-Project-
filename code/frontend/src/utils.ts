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
