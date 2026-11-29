/**
 * Fails when `main`'s protection has weakened, or when the contexts it requires and the checks
 * `.github/workflows/ci.yml` reports have drifted apart.
 *
 * Two comparisons, both against the committed `agents/protection.expected.json`:
 *
 *   1. Live protection vs the file — the five contexts, their app pin, `strict`,
 *      `enforce_admins`, force pushes and deletions. Settings are the part nothing else guards:
 *      a click in the UI can turn `strict` off and every check still goes green, which is how a
 *      pull request tested against a stale base would start landing again.
 *   2. Protection's contexts vs the job names of `ci.yml`'s latest completed push run on the
 *      branch — a renamed job leaves protection waiting for a context nothing reports (every
 *      pull request unmergeable, with no red check to point at), and a job nobody requires runs
 *      green and gates nothing (how `migrations`, `docker` and `audit` stayed advisory, T-015).
 *
 * Reading the live values needs Administration read. `GITHUB_TOKEN` cannot be granted it, so
 * with only that token the job verifies the contexts, the app pin when it is visible, and
 * `enforce_admins` through `enforcement_level`; the other three settings are printed as
 * UNVERIFIED rather than assumed to pass. A `PROTECTION_TOKEN` secret with Administration read
 * verifies all four. `node scripts/protection-drift.mjs` reproduces it locally with a token that
 * can read protection.
 */
import fs from "node:fs";

const API = process.env.GITHUB_API_URL ?? "https://api.github.com";
const REPO = process.env.GITHUB_REPOSITORY;
const TOKEN = process.env.PROTECTION_TOKEN || process.env.GITHUB_TOKEN;
const WORKFLOW = "ci.yml";

const expected = JSON.parse(
  fs.readFileSync(new URL("../agents/protection.expected.json", import.meta.url), "utf8"),
);
const BRANCH = expected.branch;
const EXPECTED_APP_ID = expected.requiredStatusChecks.appId;
const EXPECTED_CONTEXTS = expected.requiredStatusChecks.contexts;

/**
 * The two directions of contract drift, kept pure so both can be exercised without the API.
 * Either is fatal: protection waiting for a check nothing reports, or a check nobody requires.
 */
export function diffProtection({ required, reported }) {
  const missing = required.filter((context) => !reported.includes(context));
  const extra = reported.filter((context) => !required.includes(context));
  return { missing, extra };
}

async function apiGet(path) {
  const response = await fetch(`${API}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `token ${TOKEN}`,
      "user-agent": "kanso-protection-drift",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`GET ${path} -> ${response.status} ${body.slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/** Contexts the rulesets add. Empty is normal; anything here must be recorded in the file. */
async function readRulesetContexts() {
  try {
    const rules = await apiGet(`/repos/${REPO}/rules/branches/${BRANCH}?per_page=100`);
    return rules.flatMap((rule) =>
      rule.type === "required_status_checks"
        ? (rule.parameters?.required_status_checks ?? []).map((check) => check.context)
        : [],
    );
  } catch {
    // Rulesets are an optional second layer; classic protection is what this repo uses, and an
    // unreadable ruleset list must not fail the check on its own.
    return [];
  }
}

async function readLive() {
  // Admin read first: one call, and the only response that carries the app pin and all four
  // settings.
  try {
    const protection = await apiGet(`/repos/${REPO}/branches/${BRANCH}/protection`);
    const checks = protection.required_status_checks?.checks ?? [];
    return {
      contexts: protection.required_status_checks?.contexts ?? [],
      appIds: Object.fromEntries(checks.map((check) => [check.context, check.app_id])),
      pinned: checks.length > 0,
      settings: {
        strict: protection.required_status_checks?.strict,
        enforceAdmins: protection.enforce_admins?.enabled,
        allowForcePushes: protection.allow_force_pushes?.enabled,
        allowDeletions: protection.allow_deletions?.enabled,
      },
      source: "protection endpoint (Administration read)",
    };
  } catch (error) {
    if (error.status !== 403 && error.status !== 404) throw error;
  }

  // Fallback: the token has no Administration read. The branch endpoint returns only
  // `enabled` and `required_status_checks`, whose `enforcement_level` is its spelling of
  // enforce_admins ("everyone" means admins are bound too).
  const branch = await apiGet(`/repos/${REPO}/branches/${BRANCH}`);
  if (!branch.protection?.enabled) {
    // Two different causes, one dangerous outcome: do not let either read as a pass.
    throw new Error(
      `cannot read ${BRANCH}'s required checks: the classic endpoint needs Administration read ` +
        `and the branch endpoint returns protection only to a token with push access, so either ` +
        `${BRANCH} is unprotected or this token cannot see the contexts. Neither is a pass.`,
    );
  }
  const live = branch.protection.required_status_checks ?? {};
  return {
    contexts: live.contexts ?? [],
    appIds: {},
    pinned: false,
    settings: {
      strict: undefined,
      enforceAdmins:
        live.enforcement_level === undefined ? undefined : live.enforcement_level === "everyone",
      allowForcePushes: undefined,
      allowDeletions: undefined,
    },
    source: "branch endpoint (no app pin, partial settings)",
  };
}

async function readReported() {
  const runs = await apiGet(
    `/repos/${REPO}/actions/workflows/${WORKFLOW}/runs` +
      `?branch=${BRANCH}&event=push&status=completed&per_page=1`,
  );
  const run = runs.workflow_runs?.[0];
  if (!run) throw new Error(`no completed ${WORKFLOW} push run on ${BRANCH} to compare against`);

  const jobs = await apiGet(`/repos/${REPO}/actions/runs/${run.id}/jobs?per_page=100`);
  const names = [...new Set((jobs.jobs ?? []).map((job) => job.name))];
  if (names.length === 0) throw new Error(`run ${run.id} reported no jobs`);
  return { names, run };
}

function fail(lines) {
  for (const line of lines) console.error(line);
  process.exitCode = 1;
}

async function main() {
  if (!REPO || !TOKEN) {
    console.error("GITHUB_REPOSITORY and GITHUB_TOKEN (or PROTECTION_TOKEN) must be set");
    process.exitCode = 2;
    return;
  }

  const [live, rulesetContexts, reported] = await Promise.all([
    readLive(),
    readRulesetContexts(),
    readReported(),
  ]);

  const required = [...new Set([...live.contexts, ...rulesetContexts])];
  const { missing, extra } = diffProtection({ required, reported: reported.names });
  const notRecorded = required.filter((context) => !EXPECTED_CONTEXTS.includes(context));
  const notRequired = EXPECTED_CONTEXTS.filter((context) => !required.includes(context));
  // Only contexts that actually exist can be unpinned; a context missing from protection is
  // already reported as a removed gate, and naming it twice reads like two problems.
  const unpinned = live.pinned
    ? EXPECTED_CONTEXTS.filter(
        (context) => required.includes(context) && live.appIds[context] !== EXPECTED_APP_ID,
      )
    : [];

  const unverified = [];
  const weakened = [];
  for (const [setting, wanted] of Object.entries(expected.settings)) {
    const actual = live.settings[setting];
    if (actual === undefined) unverified.push(`${setting} (expected ${wanted})`);
    else if (actual !== wanted) weakened.push(`${setting}: expected ${wanted}, live ${actual}`);
  }

  console.log(`live from: ${live.source}`);
  console.log(`required (${BRANCH}): ${required.length ? required.join(" | ") : "(none)"}`);
  console.log(`reported (${WORKFLOW} run ${reported.run.id}, ${reported.run.head_sha?.slice(0, 7)}): ${reported.names.join(" | ")}`);
  console.log(`reported run: ${reported.run.html_url}`);
  console.log(
    `expected: ${EXPECTED_CONTEXTS.length} contexts pinned to app ${EXPECTED_APP_ID}, ` +
      Object.entries(expected.settings)
        .map(([key, value]) => `${key}=${value}`)
        .join(", "),
  );

  if (unverified.length > 0) {
    // A warning annotation, so the gap shows up on the run rather than scrolling away.
    console.log(
      `::warning title=Protection posture partly unverified::${unverified.join(", ")}. ` +
        `Add a PROTECTION_TOKEN secret with Administration read to verify these.`,
    );
  }

  const problems = [];
  if (required.length === 0) {
    problems.push(`FAIL: ${BRANCH} requires no status checks; every pull request can merge`);
  }
  for (const context of notRequired) {
    problems.push(
      `FAIL: expected context "${context}" is no longer required on ${BRANCH} — the gate was removed`,
    );
  }
  for (const context of notRecorded) {
    problems.push(
      `FAIL: ${BRANCH} requires "${context}", which agents/protection.expected.json does not record`,
    );
  }
  for (const context of missing) {
    problems.push(
      `FAIL: required context "${context}" is reported by no job — a pull request can never merge`,
    );
  }
  for (const context of extra) {
    problems.push(`FAIL: job "${context}" runs but is not required — a red run of it merges anyway`);
  }
  for (const context of unpinned) {
    problems.push(
      `FAIL: required context "${context}" is not pinned to the GitHub Actions app (${EXPECTED_APP_ID})`,
    );
  }
  problems.push(...weakened.map((line) => `FAIL: setting ${line}`));

  if (problems.length > 0) {
    problems.push(
      "Fix: restore protection on main to agents/protection.expected.json — the contexts are the " +
        `job \`name:\` fields in ${WORKFLOW}. If the new state is deliberate, change the file and ` +
        "the settings in the same pull request, so the diff shows which gate was given up.",
    );
    fail(problems);
    return;
  }

  console.log(
    `OK: ${required.length} required contexts match the file and are all reported; ` +
      `every job required; ${Object.keys(expected.settings).length - unverified.length} of ` +
      `${Object.keys(expected.settings).length} settings verified`,
  );
}

await main();
