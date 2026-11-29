/**
 * The instant the visual gate freezes both clocks at (ADR-17).
 *
 * The server reads it through `KANSO_TEST_NOW` (set by `playwright.config.ts`)
 * and every page gets it through `page.clock.setFixedTime`, so seed due dates,
 * record timestamps and the calendar's "today" all agree. Noon UTC keeps the
 * local date stable in any timezone; the browser is pinned to UTC as well.
 *
 * Changing this value re-renders every baseline: the calendar month, the
 * "overdue" labels and the weekly chart buckets all move with it.
 */
export const PINNED_NOW = "2026-06-15T12:00:00.000Z";
