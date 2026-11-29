/**
 * Fails when `main`'s protection has weakened, or when the contexts it requires and the checks
 * `.github/workflows/ci.yml` reports have drifted apart.
 *
 * Three comparisons, all against the committed `agents/protection.expected.json`:
 *
 *   1. The rules applying to `main` vs the file — the five contexts, their app pin, `strict`,
 *      force pushes and deletions. Settings are the part nothing else guards: a click in the UI
 *      can turn `strict` off and every check still goes green, which is how a pull request tested
 *      against a stale base would start landing again.
 *   2. The ruleset that carries them — found by name, `active`, and the only one targeting
 *      `main`. A ruleset switched to `evaluate` or `disabled` keeps its rules in the API while
 *      enforcing nothing, and a ruleset nobody recorded is a second layer the file cannot
 *      describe.
 *   3. The required contexts vs the job names of `ci.yml`'s latest completed push run on the
 *      branch — a renamed job leaves protection waiting for a context nothing reports (every
 *      pull request unmergeable, with no red check to point at), and a job nobody requires runs
 *      green and gates nothing (how `migrations`, `docker` and `audit` stayed advisory, T-015).
 *
 * Everything here is readable with `GITHUB_TOKEN` (`contents: read`), which is the reason
 * protection lives in a ruleset: rules are visible to anyone who can read the repository, while
 * the classic protection endpoints need Administration read. The one exception is the ruleset's
 * `bypass_actors`, which GitHub omits for callers without write access to the ruleset — so
 * "admins are bound" stays UNVERIFIED in CI unless a `PROTECTION_TOKEN` secret with that access
 * is set. Unreadable values are printed, never counted as passes: `node
 * scripts/protection-drift.mjs` with an admin token is the full check.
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
const RULESET_NAME = expected.ruleset.name;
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

async function apiGet(path, { allow = [] } = {}) {
  const response = await fetch(`${API}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `token ${TOKEN}`,
      "user-agent": "kanso-protection-drift",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (allow.includes(response.status)) return null;
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`GET ${path} -> ${response.status} ${body.slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/**
 * The rules that actually apply to the branch, which is what a merge is checked against: rules
 * from every active ruleset are aggregated here, whatever their source.
 */
async function readRules() {
  const rules = await apiGet(`/repos/${REPO}/rules/branches/${BRANCH}?per_page=100`);
  const statusChecks = rules.find((rule) => rule.type === "required_status_checks");
  const checks = statusChecks?.parameters?.required_status_checks ?? [];
  const has = (type) => rules.some((rule) => rule.type === type);

  return {
    contexts: checks.map((check) => check.context),
    // `integration_id` is the app a context must come from. Absent means "any app" — the state
    // recreating the rule by hand leaves behind — so it is kept as null rather than dropped, and
    // the pin check below fails on it.
    appIds: Object.fromEntries(
      checks.map((check) => [check.context, check.integration_id ?? null]),
    ),
    pinned: checks.length > 0,
    rules: rules.map((rule) => rule.type),
    settings: {
      strict: statusChecks
        ? statusChecks.parameters?.strict_required_status_checks_policy === true
        : undefined,
      // These two are definite either way: the absence of the rule is GitHub saying the action
      // is allowed, so it is a real "true", not an unknown.
      allowForcePushes: !has("non_fast_forward"),
      allowDeletions: !has("deletion"),
    },
  };
}

/**
 * The ruleset the file names, plus any other one that also targets the branch.
 *
 * The list endpoint returns summaries — no `conditions`, no `bypass_actors` — so each branch
 * ruleset is fetched in full before it is judged. Matched on the name, never on the list's
 * shape: the name is the one thing the file can assert that no response trims.
 */
async function readRulesets() {
  let list;
  try {
    list = await apiGet(`/repos/${REPO}/rulesets?includes_parents=true&per_page=100`);
  } catch (error) {
    if (error.status !== 403 && error.status !== 404) throw error;
    // The token can read the rules but not the ruleset objects. Say so rather than failing the
    // settings, which are still fully covered by readRules().
    return { readable: false, mine: null, others: [], unknownTargeting: [] };
  }

  const details = [];
  for (const summary of list.filter((ruleset) => ruleset.target === "branch")) {
    const detail = await apiGet(`/repos/${REPO}/rulesets/${summary.id}`, { allow: [403, 404] });
    if (detail) details.push(detail);
  }

  // `include` is absent when the token cannot see the targeting. That is not a pass and not a
  // failure: the rules on the branch already prove the name ruleset applies, and a ruleset whose
  // targeting is unknown is reported as unverified instead of guessed at.
  const targetsBranch = (ruleset) => {
    const include = ruleset.conditions?.ref_name?.include;
    if (!include) return undefined;
    return include.some(
      (pattern) =>
        pattern === `refs/heads/${BRANCH}` ||
        pattern === "~DEFAULT_BRANCH" ||
        pattern === "refs/heads/*",
    );
  };

  const others = [];
  const unknownTargeting = [];
  let mine = null;
  for (const ruleset of details) {
    const targets = targetsBranch(ruleset);
    if (ruleset.name === RULESET_NAME) {
      mine = ruleset;
      continue;
    }
    if (targets === undefined) unknownTargeting.push(ruleset.name);
    else if (targets) others.push(ruleset);
  }

  return { readable: true, mine, others, unknownTargeting };
}

/**
 * Classic branch protection is readable by any token through the branch itself. It must be off:
 * covering `main` from two places means a change in either one is drift the file cannot describe.
 */
async function readClassicProtection() {
  const branch = await apiGet(`/repos/${REPO}/branches/${BRANCH}`);
  return branch.protection?.enabled === true;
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

  const [rules, rulesetList, classic, reported] = await Promise.all([
    readRules(),
    readRulesets(),
    readClassicProtection(),
    readReported(),
  ]);
  // An empty bypass list is this repository's form of `enforce_admins: true` — nobody can step
  // over the rules, the owner included. GitHub omits the list for a caller without write access,
  // so `undefined` means "could not be read", never "no bypass".
  const bypass =
    rulesetList.mine && Array.isArray(rulesetList.mine.bypass_actors)
      ? rulesetList.mine.bypass_actors.length === 0
      : undefined;

  const required = rules.contexts;
  const { missing, extra } = diffProtection({ required, reported: reported.names });
  const notRecorded = required.filter((context) => !EXPECTED_CONTEXTS.includes(context));
  const notRequired = EXPECTED_CONTEXTS.filter((context) => !required.includes(context));
  // Only contexts that actually exist can be unpinned; a context missing from protection is
  // already reported as a removed gate, and naming it twice reads like two problems.
  const unpinned = rules.pinned
    ? EXPECTED_CONTEXTS.filter(
        (context) => required.includes(context) && rules.appIds[context] !== EXPECTED_APP_ID,
      )
    : [];

  const unverified = [];
  const weakened = [];
  for (const [setting, wanted] of Object.entries(expected.settings)) {
    const actual = setting === "enforceAdmins" ? bypass : rules.settings[setting];
    if (actual === undefined) unverified.push(`${setting} (expected ${wanted})`);
    else if (actual !== wanted) weakened.push(`${setting}: expected ${wanted}, live ${actual}`);
  }
  if (!rulesetList.readable) {
    unverified.push(`the ruleset itself (expected "${RULESET_NAME}", ${expected.ruleset.enforcement})`);
  }
  for (const name of rulesetList.unknownTargeting) {
    unverified.push(`whether ruleset "${name}" also targets ${BRANCH}`);
  }

  console.log(`live from: branch rules (${rules.rules.length} applying to ${BRANCH})`);
  console.log(`rules on ${BRANCH}: ${rules.rules.length ? rules.rules.join(" | ") : "(none)"}`);
  console.log(
    rulesetList.readable
      ? `ruleset: ${rulesetList.mine ? `"${rulesetList.mine.name}" (${rulesetList.mine.enforcement})` : `no ruleset named "${RULESET_NAME}"`}` +
          ` — ${rulesetList.others.length} other${rulesetList.others.length === 1 ? "" : "s"} targeting ${BRANCH}`
      : "ruleset: not readable with this token",
  );
  console.log(
    `classic protection: ${classic ? "enabled (must be off)" : "off"}`,
  );
  console.log(`required (${BRANCH}): ${required.length ? required.join(" | ") : "(none)"}`);
  console.log(
    `reported (${WORKFLOW} run ${reported.run.id}, ${reported.run.head_sha?.slice(0, 7)}): ` +
      reported.names.join(" | "),
  );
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
        "GitHub hides these from a token without write access to the ruleset; add a " +
        "PROTECTION_TOKEN secret with it to verify them.",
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

  if (rulesetList.readable && !rulesetList.mine) {
    problems.push(
      `FAIL: no ruleset named "${RULESET_NAME}" — the rules above come from somewhere the file ` +
        "does not describe",
    );
  }
  if (rulesetList.mine && rulesetList.mine.enforcement !== expected.ruleset.enforcement) {
    problems.push(
      `FAIL: ruleset "${RULESET_NAME}" is ${rulesetList.mine.enforcement}, expected ` +
        `${expected.ruleset.enforcement} — a ruleset that is not active enforces nothing`,
    );
  }
  for (const other of rulesetList.others) {
    problems.push(
      `FAIL: ruleset "${other.name}" also targets ${BRANCH} — the file describes one ruleset, so ` +
        "this is a second layer nobody recorded",
    );
  }
  if (classic) {
    problems.push(
      `FAIL: ${BRANCH} still has classic branch protection enabled — protection must live in the ` +
        "ruleset alone, or the file stops describing the whole posture",
    );
  }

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
