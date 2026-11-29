import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * The one axe pass every accessibility spec uses (ADR-14…18).
 *
 * WCAG 2.0/2.1 A and AA only: this is a gate, not a style report. Serious and
 * critical impacts fail; moderate and minor are not treated as blocking because
 * a gate full of judgement calls gets bypassed. The surface label names the
 * exact state in the failure message, since a dialog and the page behind it can
 * produce very different nodes.
 */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

const BLOCKING_IMPACTS = new Set(["serious", "critical"]);

/**
 * Let finite animations settle before measuring.
 *
 * Playwright calls an element visible while it is still at `opacity: 0`, and the
 * dialog panel rises over 180 ms. Axe cannot resolve a background through a
 * partially transparent ancestor, so a dialog caught mid-rise reports every
 * label inside it as low contrast — a state no person ever reads. Infinite
 * animations (the pending-preview pulse) are skipped, since they never finish.
 */
async function settle(page: Page) {
  await page.evaluate(async () => {
    const running = document.getAnimations().filter((animation) => {
      const timing = animation.effect?.getComputedTiming();
      return timing?.iterations !== Infinity;
    });
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
  });
}

export async function audit(page: Page, surface: string) {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = results.violations.filter((violation) =>
    BLOCKING_IMPACTS.has(violation.impact ?? ""),
  );

  expect(
    blocking.map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.nodes
          .map((node) => node.target.join(" "))
          .join(", ")}`,
    ),
    `${surface} has serious or critical axe violations`,
  ).toEqual([]);
}
