import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";

/**
 * The scheduled tester-link check must fail for the right reason, because its only reader is
 * whoever looks at a red run in the Actions tab — a run that says "something failed" is no better
 * than no check. Importing the script must also not fire requests at whatever URL is on disk, which
 * matters here: this file imports it.
 */
const { judge, edgeHint, followDashboard } = await import("../scripts/check-tester-url.mjs");

/** A throwaway origin, so the redirect walk is exercised without the network or a real guest. */
const withServer = async (
  handler: Parameters<typeof createServer>[1],
  run: (base: string) => Promise<void>,
) => {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
};

const ok = (status: number, body = "") => ({ path: "/", status, body, ms: 10 });

describe("the tester-link check", () => {
  it("passes a deployment that answers all three probes", () => {
    expect(
      judge({
        health: ok(200, JSON.stringify({ ok: true, db: "up" })),
        dashboard: ok(200, "<html>"),
        missing: ok(404, "not found"),
      }),
    ).toEqual([]);
  });

  it("names the health status when the tunnel answers an error page", () => {
    const problems = judge({
      health: ok(502, "<html>error code: 1033</html>"),
      dashboard: ok(200),
      missing: ok(404),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("health");
    expect(problems[0]).toContain("502");
    expect(problems[0]).toContain("expected 200");
  });

  it("treats no answer as the host being gone, not as a status", () => {
    const problems = judge({
      health: { path: "/api/health", status: null, error: "ENOTFOUND", body: "", ms: 4 },
      dashboard: ok(200),
      missing: ok(404),
    });
    expect(problems[0]).toContain("no answer");
    expect(problems[0]).toContain("ENOTFOUND");
    expect(problems[0]).toContain("revoked");
  });

  it("fails when the database is down behind a 200", () => {
    const problems = judge({
      health: ok(200, JSON.stringify({ ok: false, db: "down" })),
      dashboard: ok(200),
      missing: ok(404),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("database is down");
  });

  it("fails when health answers 200 with something that is not JSON", () => {
    const problems = judge({ health: ok(200, "<html>"), dashboard: ok(200), missing: ok(404) });
    expect(problems).toEqual(["health: 200 but the body is not JSON"]);
  });

  it("fails on a dashboard that stops at the identity redirect", () => {
    const problems = judge({
      health: ok(200, JSON.stringify({ ok: true, db: "up" })),
      dashboard: ok(307),
      missing: ok(404),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("dashboard");
    expect(problems[0]).toContain("identity redirect");
  });

  it("reports a redirect loop as a loop", () => {
    const problems = judge({
      health: ok(200, JSON.stringify({ ok: true, db: "up" })),
      dashboard: {
        path: "/dashboard",
        status: 307,
        error: "redirect loop (/dashboard → /api/device → /dashboard)",
        body: "",
        ms: 30,
      },
      missing: ok(404),
    });
    expect(problems[0]).toContain("redirect loop");
  });

  it("fails when an unknown path is answered as content", () => {
    const problems = judge({
      health: ok(200, JSON.stringify({ ok: true, db: "up" })),
      dashboard: ok(200),
      missing: ok(200, "<html>proxy</html>"),
    });
    expect(problems).toEqual(["unknown path: answered 200, expected 404"]);
  });
});

describe("the dashboard redirect walk", () => {
  it("carries the cookie the identity hop sets and reaches 200", async () => {
    await withServer(
      (request, response) => {
        if (request.url === "/api/device") {
          response.writeHead(307, { location: "/dashboard", "set-cookie": "kanso_device=abc; Path=/; HttpOnly" });
          response.end();
          return;
        }
        // Only a request that carries the cookie gets the page, which is what the browser does.
        const signedIn = String(request.headers.cookie ?? "").includes("kanso_device=abc");
        if (!signedIn) {
          response.writeHead(307, { location: "/api/device" });
          response.end();
          return;
        }
        response.writeHead(200, { "content-type": "text/html" });
        response.end("<html>dashboard</html>");
      },
      async (base) => {
        const result = await followDashboard(base);
        expect(result.status).toBe(200);
        expect(result.error).toBeUndefined();
      },
    );
  });

  it("reports a real loop instead of burning the hop budget silently", async () => {
    await withServer(
      (_request, response) => {
        response.writeHead(307, { location: "/dashboard" });
        response.end();
      },
      async (base) => {
        const result = await followDashboard(base);
        expect(result.status).toBe(307);
        expect(result.error).toContain("redirect loop");
      },
    );
  });
});

describe("the edge hint", () => {
  it("recognises Cloudflare's tunnel-down pages", () => {
    expect(edgeHint("<h1>Error 1033</h1><p>Argo Tunnel error</p>")).toContain("1033");
    expect(edgeHint("error code: 530")).toContain("530");
  });

  it("says nothing about a normal page", () => {
    expect(edgeHint(JSON.stringify({ ok: true, db: "up" }))).toBeNull();
    expect(edgeHint(undefined)).toBeNull();
  });
});
