import { describe, expect, it } from "vitest";
import { dueMeta, dueMetaForTask, formatDate } from "../lib/format";

function isoDaysFromNow(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

describe("a task's due label", () => {
  it("still warns about an open task whose date has passed", () => {
    const dueDate = isoDaysFromNow(-6);
    const meta = dueMetaForTask({ status: "todo", dueDate });
    expect(meta.tone).toBe("overdue");
    expect(meta.label).toBe("6d overdue");
    // The raw helper keeps the same answer; the status is what changes it.
    expect(dueMeta(dueDate)).toEqual(meta);
  });

  it("does not call a completed task overdue, while keeping its date", () => {
    const dueDate = isoDaysFromNow(-6);
    const meta = dueMetaForTask({ status: "done", dueDate });
    expect(meta.tone).toBe("later");
    expect(meta.label).toBe(formatDate(dueDate));
    expect(meta.label).not.toMatch(/overdue/i);
  });

  it("has nothing to say when a completed task never had a date", () => {
    expect(dueMetaForTask({ status: "done", dueDate: null })).toEqual({
      label: "No due date",
      tone: "none",
    });
  });
});
