/**
 * The server's single source of "now".
 *
 * The end-to-end suite pins this through `KANSO_TEST_NOW` (ADR-17): generated
 * tasks carry dates relative to today, and their timestamps feed the activity
 * feed and the notes panel, so a screenshot of the calendar or a due label
 * would otherwise drift every day and every month. The variable is read only
 * outside production, so a stray environment value can never freeze sessions,
 * budgets or rate limits in a deployment. The browser half of the same instant
 * is set by `page.clock.setFixedTime` in `e2e/visual.spec.ts`.
 */
const TEST_NOW_ENV = "KANSO_TEST_NOW";

export function nowDate(): Date {
  if (process.env.NODE_ENV !== "production") {
    const fixed = process.env[TEST_NOW_ENV];
    if (fixed) {
      const parsed = new Date(fixed);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
  }
  return new Date();
}
