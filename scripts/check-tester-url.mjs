/**
 * Checks that the public tester link still answers, and fails loudly when it does not.
 *
 * The link is a Cloudflare **quick** tunnel in front of the Docker container on
 * `127.0.0.1:3211`. It dies in ways nobody has to touch this repository to cause, and all of them
 * have happened already:
 *
 *   - Cloudflare retires the hostname. cloudflared logs `Unauthorized: Tunnel not found` and every
 *     request answers `000` while the container is healthy (2026-12-09, T-059).
 *   - The tunnel process stops (a reboot). The edge answers `502` and error 1033/530.
 *   - The host serves a build older than `main` (T-055). That one still answers `200`, so this
 *     script cannot see it: nothing in a response names the build. The fix for it stays the
 *     rebuild step, not this check.
 *
 * So it probes what a tester hits and nothing more: the health JSON, the dashboard after the
 * identity redirect, and a 404 for an unknown path. Every probe reports its status or the reason
 * it got no answer, and a failure exits non-zero with one `::error::` line naming the URL, so the
 * red scheduled run says which link is dead instead of only that something is.
 *
 * The URL comes from `TESTER_URL` when set (a repository variable, for the durable host T-002
 * will give), else from `agents/tester-url.txt` — one line, the file the restart recipe edits.
 *
 * Usage: `node scripts/check-tester-url.mjs [url]`
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const TIMEOUT_MS = 15_000;
const MAX_HOPS = 5;

/**
 * One request. A network failure is data, not an exception: `status` is null and `error` says why,
 * which is how a retired hostname (`fetch failed`, `ENOTFOUND`) is told apart from a `502` page
 * from the edge.
 */
async function request(url, headers = {}) {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "kanso-tester-url-check", ...headers },
    });
    const body = await response.text();
    return {
      status: response.status,
      location: response.headers.get("location"),
      cookies: response.headers.getSetCookie?.() ?? [],
      body,
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      status: null,
      error: error?.cause?.code ?? error?.name ?? String(error),
      body: "",
      ms: Date.now() - started,
    };
  }
}

async function probe(base, path) {
  const result = await request(new URL(path, base));
  return { path, status: result.status, body: result.body, error: result.error, ms: result.ms };
}

/**
 * The dashboard mints a guest identity: it answers `307` to `/api/device?next=/dashboard`, which
 * sets the cookie and redirects back. A plain `fetch` follows redirects but keeps no cookies, so it
 * comes back to `/dashboard` without one forever — the loop this walks by hand, carrying the
 * `set-cookie` values a browser would keep. A loop is reported as a loop rather than a timeout.
 */
export async function followDashboard(base) {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  const visited = [];
  let current = new URL("/dashboard", base);
  const started = Date.now();

  for (let hop = 0; hop < MAX_HOPS; hop += 1) {
    // A loop is the same page asked twice with the same cookies, never a page asked twice: the
    // identity redirect deliberately sends `/dashboard` → `/api/device` → `/dashboard`, and the
    // second `/dashboard` carries the cookie the middle hop set, so it answers 200.
    const signature = `${current.pathname}${current.search}|${cookieHeader()}`;
    if (visited.includes(signature)) {
      return {
        path: "/dashboard",
        status: 307,
        body: "",
        error: `redirect loop (${[...visited, signature]
          .map((step) => step.split("|")[0])
          .join(" → ")})`,
        ms: Date.now() - started,
      };
    }
    visited.push(signature);
    const result = await request(current, jar.size ? { cookie: cookieHeader() } : {});
    if (result.status === null) {
      return { path: "/dashboard", status: null, error: result.error, body: "", ms: Date.now() - started };
    }
    for (const raw of result.cookies) {
      const [pair] = raw.split(";");
      const index = pair.indexOf("=");
      if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
    if (result.status >= 300 && result.status < 400 && result.location) {
      current = new URL(result.location, current);
      continue;
    }
    return {
      path: "/dashboard",
      status: result.status,
      body: result.body,
      ms: Date.now() - started,
    };
  }

  return {
    path: "/dashboard",
    status: 307,
    body: "",
    error: `still redirecting after ${MAX_HOPS} hops`,
    ms: Date.now() - started,
  };
}

/**
 * The judgement is separate from the requests, so it can be exercised without a network and each
 * failure's message is written once.
 */
export function judge({ health, dashboard, missing }) {
  const problems = [];

  const describe = (result) =>
    result.status === null
      ? `no answer (${result.error ?? "no reply"})`
      : result.error
        ? `${result.status} — ${result.error}`
        : `answered ${result.status}`;

  if (health.status !== 200) {
    problems.push(
      `health: ${describe(health)}` +
        (health.status === null ? " — the tunnel is gone or the edge revoked the host" : ", expected 200"),
    );
  } else {
    let parsed = null;
    try {
      parsed = JSON.parse(health.body);
    } catch {
      problems.push("health: 200 but the body is not JSON");
    }
    if (parsed && (parsed.ok !== true || parsed.db !== "up")) {
      problems.push(`health: 200 but it reports ${JSON.stringify(parsed)} — the database is down`);
    }
  }

  // A 200 at the end of the identity redirect is what a tester's browser gets; anything else means
  // the first screen of the deployment does not open.
  if (dashboard.status !== 200) {
    problems.push(`dashboard: ${describe(dashboard)}, expected 200 after the identity redirect`);
  }

  // An unknown route is the one answer every deployment gives. A 200 here means something other
  // than the app is answering the URL (a captive proxy, an error page served as content).
  if (missing.status !== 404) {
    problems.push(`unknown path: ${describe(missing)}, expected 404`);
  }

  return problems;
}

/**
 * The edge's own tunnel-down pages, so the run says what happened instead of a bare status.
 * Cloudflare answers 1033 when the origin tunnel is not connected and 530 for an origin error.
 */
export function edgeHint(body) {
  const text = String(body ?? "");
  if (/error code:?\s*1033/i.test(text) || /Argo Tunnel error/i.test(text)) {
    return "Cloudflare says the tunnel is not connected (1033) — restart cloudflared";
  }
  if (/error code:?\s*530/i.test(text)) {
    return "Cloudflare answered 530 — the origin is not reachable from the edge";
  }
  return null;
}

function readUrl() {
  const fromEnv = process.env.TESTER_URL?.trim();
  if (fromEnv) return { url: fromEnv, source: "TESTER_URL" };
  // Only a URL, never a switch: `node script --flag` must fall through to the file rather than
  // reach `new URL()` as a host.
  const fromArg = process.argv[2]?.trim();
  if (fromArg && /^https?:\/\//i.test(fromArg)) return { url: fromArg, source: "argument" };
  const file = new URL("../agents/tester-url.txt", import.meta.url);
  if (!fs.existsSync(file)) return null;
  const url = fs.readFileSync(file, "utf8").split(/\r?\n/).find((line) => line.trim())?.trim();
  return url ? { url, source: "agents/tester-url.txt" } : null;
}

async function main() {
  const target = readUrl();
  if (!target) {
    console.error(
      "No URL to check. Set TESTER_URL, pass one as an argument, or write the current host to " +
        "agents/tester-url.txt.",
    );
    process.exitCode = 2;
    return;
  }

  const base = target.url.replace(/\/+$/, "");
  try {
    new URL(base);
  } catch {
    console.error(`Not a URL: ${target.url} (from ${target.source})`);
    process.exitCode = 2;
    return;
  }

  const [health, dashboard, missing] = await Promise.all([
    probe(base, "/api/health"),
    followDashboard(base),
    // A stable path that no route matches (`/nope` is used by hand); the segment makes each run's
    // request distinguishable in the server log if one is ever needed.
    probe(base, "/no-such-page"),
  ]);

  const label = (result) =>
    `${result.path} → ${result.status ?? `no answer (${result.error})`}` +
    `${result.error && result.status !== null ? ` (${result.error})` : ""} in ${result.ms} ms`;
  console.log(`checking ${base} (from ${target.source})`);
  console.log(`  ${label(health)}  ${String(health.body ?? "").slice(0, 80)}`.trimEnd());
  console.log(`  ${label(dashboard)}`);
  console.log(`  ${label(missing)}`);

  const problems = judge({ health, dashboard, missing });
  if (problems.length === 0) {
    console.log("OK: the tester link answers on all three probes");
    return;
  }

  const hint = [health, dashboard, missing].map((result) => edgeHint(result.body)).find(Boolean);
  for (const problem of problems) console.error(`FAIL: ${problem}`);
  if (hint) console.error(`cause: ${hint}`);
  console.error(
    `::error title=Tester link is down::${base} — ${problems[0]}. Restart the tunnel (recipe in ` +
      "agents/log/2026-12-09-tester-tunnel.md) and update the URL.",
  );
  process.exitCode = 1;
}

// Importing this file (tests/tester-url.test.ts) must not fire requests at whatever URL is on disk.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
