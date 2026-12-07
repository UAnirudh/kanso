import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { providerLabel, providerSentence } from "../lib/ai/provider";

describe("provider wording", () => {
  it("names the model when one is configured", () => {
    expect(providerLabel({ kind: "model", model: "qwen/qwen3-32b" })).toBe(
      "Groq · qwen/qwen3-32b",
    );
    expect(providerSentence({ kind: "model", model: "qwen/qwen3-32b" })).toContain(
      "qwen/qwen3-32b",
    );
  });

  it("keeps configuration details out of tester-facing copy", () => {
    const info = { kind: "local" as const, model: "deterministic-rules-v1" };
    for (const text of [providerLabel(info), providerSentence(info)]) {
      expect(text).not.toMatch(/GROQ_API_KEY|\.env|API key/i);
    }
    expect(providerLabel(info)).toBe("Plan engine");
  });

  // The helper is only worth having if the surfaces read it. T-049 stopped at the
  // dashboard, metrics and sign-in because the workspace panel sits inside the visual
  // gate; this pins the panel to the same words so a sixth spelling cannot reappear.
  it("keeps the workspace assistant panel on the shared wording", () => {
    const panel = readFileSync("components/workspace/AiPanel.tsx", "utf8");
    expect(panel).toContain("providerLabel(");
    expect(panel).not.toMatch(/Local planner|no API key|local planner/);
  });
});