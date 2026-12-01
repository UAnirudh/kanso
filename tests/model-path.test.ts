import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AppAccess } from "@/lib/repo/apps";
import type { InterfaceDocument } from "@/lib/interface/types";

/**
 * The model path, without a funded key.
 *
 * CI has never made a provider call: `GROQ_API_KEY` is absent, so every run so far
 * exercised the labelled local planner and said nothing about the adapter production
 * actually uses (T-004). This file closes that gap deterministically by replaying
 * recorded chat-completion bodies from a local OpenAI-compatible server and pointing
 * `GROQ_BASE_URL` at it. The request is a real `fetch`, the response is parsed by the
 * real adapter, and the proposal is validated, stored and applied by the real
 * pipeline against a migrated SQLite file.
 *
 * No modules are mocked. What remains unverified is exactly what a recording cannot
 * prove: Groq's live authentication, latency and current output. That is what
 * `scripts/ai-provider-check.mjs` and a funded key are for.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-model-path-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

const fixtures = path.join(import.meta.dirname, "fixtures", "ai");
const SIGNATURE_PROMPT =
  "Move my tasks to the left, add a progress chart on the right, and switch to dark mode.";
const REPAIR_PROMPT = "Add a calendar to this page and switch to dark mode";

interface Transcript {
  fixture: string;
  status?: number;
  body: {
    choices?: Array<{ message?: { role?: string; content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };
}

interface RecordedRequest {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: {
    model?: string;
    temperature?: number;
    max_tokens?: number;
    response_format?: { type?: string };
    messages?: Array<{ role: string; content: string }>;
  };
}

let db: typeof import("@/lib/db");
let generation: typeof import("@/lib/services/generation");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let apps: typeof import("@/lib/repo/apps");
let ai: typeof import("@/lib/repo/ai");
let service: typeof import("@/lib/interface/service");
let pipeline: typeof import("@/lib/ai/pipeline");

let server: http.Server;
let userId: string;
let workspaceId: string;

const replies: Transcript[] = [];
const requests: RecordedRequest[] = [];

function transcript(name: string): Transcript {
  return JSON.parse(fs.readFileSync(path.join(fixtures, `${name}.json`), "utf8")) as Transcript;
}

/**
 * Generated nodes get random ids, so a fixture carries `{{component:Type}}` and the
 * replay resolves it against this case's document. A real recording against one app
 * would carry that app's ids; the substitution is the only thing standing in for the
 * random part.
 */
function resolveComponentIds<T>(value: T, document: InterfaceDocument): T {
  const ids = new Map<string, string>();
  for (const page of Object.values(document.pages)) {
    for (const node of page.components) {
      if (!ids.has(node.type)) ids.set(node.type, node.id);
    }
  }
  const rendered = JSON.stringify(value).replace(
    /\{\{component:([A-Za-z]+)\}\}/g,
    (_, type: string) => ids.get(type) ?? `missing-${type}`,
  );
  return JSON.parse(rendered) as T;
}

function enqueue(name: string, document?: InterfaceDocument): Transcript {
  const fixture = transcript(name);
  replies.push(
    document ? { ...fixture, body: resolveComponentIds(fixture.body, document) } : fixture,
  );
  return fixture;
}

function freshApp(): { appId: string; access: AppAccess; document: InterfaceDocument } {
  const generated = generation.generateApplication({
    userId,
    workspaceId,
    prompt:
      "Create a project management application with team workspaces, a kanban board, a calendar and delivery analytics",
  });
  const access = apps.requireAppAccess(generated.app.id, userId);
  const { document } = service.loadInterface(access, userId);
  return { appId: generated.app.id, access, document };
}

beforeAll(async () => {
  db = await import("@/lib/db");
  generation = await import("@/lib/services/generation");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  apps = await import("@/lib/repo/apps");
  ai = await import("@/lib/repo/ai");
  service = await import("@/lib/interface/service");
  pipeline = await import("@/lib/ai/pipeline");

  workspaceId = workspaces.ensureSharedWorkspace();
  userId = guests.resolveGuest("a".repeat(32)).id;

  server = http.createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      requests.push({
        url: request.url ?? "",
        headers: request.headers,
        body: JSON.parse(raw || "{}") as RecordedRequest["body"],
      });
      const next = replies.shift();
      if (!next) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "The transcript queue is empty." } }));
        return;
      }
      response.writeHead(next.status ?? 200, { "content-type": "application/json" });
      response.end(JSON.stringify(next.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  // A dummy key is enough: nothing leaves this machine. The adapter still has to
  // build the auth header and the OpenAI-compatible body, and the pipeline still has
  // to treat the provider as the model path rather than the local planner.
  process.env.GROQ_API_KEY = "fixture-key-never-leaves-this-test";
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${port}/openai/v1`;
  process.env.GROQ_MODEL = "qwen/qwen3-32b-fixture";
  process.env.AI_RATE_LIMIT_PER_MINUTE = "100";
});

beforeEach(() => {
  replies.length = 0;
  requests.length = 0;
  // Every case builds a fresh app, and generation is budgeted per user (T-033);
  // without this reset the five-case file would sit exactly on the limit.
  db.getDb().prepare("DELETE FROM rate_limit_events").run();
});

afterEach(() => {
  expect(replies).toHaveLength(0);
  expect(requests.length).toBeGreaterThan(0);
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_BASE_URL;
  delete process.env.GROQ_MODEL;
  delete process.env.AI_RATE_LIMIT_PER_MINUTE;
});

describe("model path over recorded Groq transcripts", () => {
  it("parses, stores and applies a recorded proposal", async () => {
    const { appId, access, document } = freshApp();
    enqueue("valid-proposal", document);

    const proposal = await pipeline.proposeInterfaceChange({
      access,
      userId,
      prompt: SIGNATURE_PROMPT,
    });

    expect(proposal.provider).toBe("groq");
    expect(proposal.model).toBe("qwen/qwen3-32b-fixture");
    expect(proposal.tokensIn).toBe(1187);
    expect(proposal.tokensOut).toBe(128);
    expect(proposal.summary).toBe("Dark workspace, tasks left, progress chart right");
    expect(proposal.operations).toHaveLength(3);
    expect(proposal.proposedDocument.theme).toBe("dark");
    expect(
      proposal.proposedDocument.pages.overview!.components.some(
        (node) => node.type === "ProgressChart",
      ),
    ).toBe(true);

    // The adapter, not a stub: URL, bearer token and the JSON-mode request body.
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("/openai/v1/chat/completions");
    expect(requests[0]!.headers.authorization).toBe("Bearer fixture-key-never-leaves-this-test");
    expect(requests[0]!.headers["content-type"]).toBe("application/json");
    expect(requests[0]!.body.model).toBe("qwen/qwen3-32b-fixture");
    expect(requests[0]!.body.response_format).toEqual({ type: "json_object" });
    expect(requests[0]!.body.temperature).toBe(0.2);
    expect(requests[0]!.body.max_tokens).toBe(1400);
    expect(requests[0]!.body.messages![0]!.content).toContain("interface planner inside Kanso");
    expect(requests[0]!.body.messages![1]!.content).toContain(SIGNATURE_PROMPT);

    const stored = ai.getAiRequest(proposal.id)!;
    expect(stored.provider).toBe("groq");
    expect(stored.model).toBe("qwen/qwen3-32b-fixture");
    expect(stored.status).toBe("proposed");
    expect(stored.tokensIn).toBe(1187);
    expect(stored.tokensOut).toBe(128);
    expect(stored.baseDocument).toBe(JSON.stringify(document));

    const applied = pipeline.applyProposal({ access, userId, requestId: proposal.id });
    expect(applied.document.theme).toBe("dark");
    expect(applied.document.pages.overview!.components.map((node) => node.type)).toContain(
      "ProgressChart",
    );
    expect(ai.getAiRequest(proposal.id)!.status).toBe("applied");
    expect(ai.getAiRequest(proposal.id)!.appId).toBe(appId);
  });

  it("repairs a malformed envelope once and bills both attempts", async () => {
    const { access, document } = freshApp();
    enqueue("invalid-envelope", document);
    enqueue("repaired-proposal", document);

    const proposal = await pipeline.proposeInterfaceChange({
      access,
      userId,
      prompt: REPAIR_PROMPT,
    });

    expect(requests).toHaveLength(2);
    expect(requests[0]!.body.temperature).toBe(0.2);
    // The repair is deterministic and cheap: the validation error goes back once.
    expect(requests[1]!.body.temperature).toBe(0);
    expect(requests[1]!.body.messages![1]!.content).toContain("could not be applied");
    expect(requests[1]!.body.messages![1]!.content).toContain("The proposed change was malformed");
    expect(requests[1]!.body.messages![1]!.content).toContain("operations");

    expect(proposal.summary).toBe("Dark workspace with a calendar");
    expect(proposal.tokensIn).toBe(962 + 874);
    expect(proposal.tokensOut).toBe(18 + 96);
    expect(
      proposal.proposedDocument.pages.overview!.components.some((node) => node.type === "Calendar"),
    ).toBe(true);

    const stored = ai.getAiRequest(proposal.id)!;
    expect(stored.status).toBe("proposed");
    expect(stored.tokensIn).toBe(1836);
    expect(stored.tokensOut).toBe(114);
  });

  it("maps a rate limit to a 429 without spending a retry", async () => {
    const { appId, access } = freshApp();
    enqueue("rate-limited");

    await expect(
      pipeline.proposeInterfaceChange({ access, userId, prompt: SIGNATURE_PROMPT }),
    ).rejects.toMatchObject({
      status: 429,
      message: "The model provider is rate limiting us. Try again in a moment.",
    });

    expect(requests).toHaveLength(1);
    const [latest] = ai.listAiRequests(appId, userId, 1);
    expect(latest!.status).toBe("failed");
    expect(ai.getAiRequest(latest!.id)!.provider).toBe("groq");
    expect(ai.getAiRequest(latest!.id)!.error).toContain("rate limiting");
  });

  it("retries a transient 5xx once and uses the second response", async () => {
    const { access, document } = freshApp();
    enqueue("server-error");
    enqueue("valid-proposal", document);

    const proposal = await pipeline.proposeInterfaceChange({
      access,
      userId,
      prompt: SIGNATURE_PROMPT,
    });

    expect(requests).toHaveLength(2);
    expect(proposal.provider).toBe("groq");
    expect(proposal.tokensIn).toBe(1187);
    expect(proposal.proposedDocument.theme).toBe("dark");
  });

  it("rejects an empty completion instead of repairing it", async () => {
    const { access } = freshApp();
    enqueue("empty-completion");

    await expect(
      pipeline.proposeInterfaceChange({ access, userId, prompt: SIGNATURE_PROMPT }),
    ).rejects.toMatchObject({
      status: 422,
      message: "The model returned an empty response.",
    });

    // One billed call, no repair: there is nothing in an empty reply to feed back.
    expect(requests).toHaveLength(1);
  });
});
