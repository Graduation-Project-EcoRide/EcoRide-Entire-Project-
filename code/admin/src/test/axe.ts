import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Fails when axe-core finds an accessibility problem in `container` (roadmap A-3.3). Colour contrast cannot be measured without a
 * real layout, so jsdom skips that rule; the browser pass in phase A10 covers it.
 */
export async function expectNoAxeViolations(container: Element): Promise<void> {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  const found = results.violations.map((v) => `${v.id} (${v.impact ?? 'n/a'}): ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(found).toEqual([]);
}
