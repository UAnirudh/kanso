import { afterEach, describe, expect, it, vi } from "vitest";
import { json, withApi } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { currentRequestId, logServerError, newRequestId, runWithRequestId } from "@/lib/log";

/**
 * A tester can only quote a reference, and a maintainer can only grep one, if
 * three things agree: the id in the message, the id in `x-request-id`, and the
 * `requestId` in the log line. The API boundary is where they meet, so that is
 * what these tests pin.
 */

const captureConsoleError = () => vi.spyOn(console, "error").mockImplementation(() => {});

const lastLine = (spy: ReturnType<typeof captureConsoleError>): Record<string, unknown> =>
  JSON.parse(String(spy.mock.calls.at(-1)?.[0])) as Record<string, unknown>;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("request references", () => {
  it("are short, stable-looking and different every time", () => {
    const first = newRequestId();
    expect(first).toMatch(/^req_[0-9a-f]{8}$/);
    expect(newRequestId()).not.toBe(first);
  });

  it("carry the ambient request id into a deeper module's log line", () => {
    const spy = captureConsoleError();
    const reference = runWithRequestId("req_12345678", () => {
      expect(currentRequestId()).toBe("req_12345678");
      return logServerError("ai", new Error("provider exploded"));
    });

    expect(reference).toBe("req_12345678");
    expect(lastLine(spy)).toMatchObject({
      level: "error",
      scope: "ai",
      requestId: "req_12345678",
      error: { name: "Error", message: "provider exploded" },
    });
  });
});

describe("withApi", () => {
  it("answers an unexpected failure with the reference it logged", async () => {
    const spy = captureConsoleError();
    const response = await withApi(
      new Request("http://localhost/api/things", { method: "POST" }),
      async () => {
        throw new Error("boom");
      },
    );

    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string; requestId: string };
    expect(response.headers.get("x-request-id")).toBe(body.requestId);
    expect(body.error).toContain(`Reference: ${body.requestId}.`);
    expect(lastLine(spy)).toMatchObject({
      level: "error",
      scope: "api",
      requestId: body.requestId,
      method: "POST",
      path: "/api/things",
      status: 500,
      error: { name: "Error", message: "boom" },
    });
  });

  it("leaves a 4xx message alone and logs nothing", async () => {
    const spy = captureConsoleError();
    const response = await withApi(
      new Request("http://localhost/api/things", { method: "PATCH" }),
      async () => {
        throw new HttpError(400, "That is your own layout.");
      },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "That is your own layout.", details: [] });
    expect(response.headers.get("x-request-id")).toMatch(/^req_[0-9a-f]{8}$/);
    expect(spy).not.toHaveBeenCalled();
  });

  it("treats a deliberate 5xx as reportable too", async () => {
    const spy = captureConsoleError();
    const response = await withApi(
      new Request("http://localhost/api/things", { method: "GET" }),
      async () => {
        throw new HttpError(503, "The assistant is resting.");
      },
    );

    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: string; requestId: string };
    expect(body.error).toBe(`The assistant is resting. Reference: ${body.requestId}.`);
    expect(lastLine(spy)).toMatchObject({ scope: "api", status: 503, path: "/api/things" });
  });

  it("returns a successful response untouched", async () => {
    const response = await withApi(
      new Request("http://localhost/api/things", { method: "GET" }),
      async () => json({ ok: true }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("x-request-id")).toBeNull();
  });
});
