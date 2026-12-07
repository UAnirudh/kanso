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
});