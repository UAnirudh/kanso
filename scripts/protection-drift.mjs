/**
 * Fails when `main`'s required status checks and the checks `.github/workflows/ci.yml`
 * actually reports have drifted apart.
 *
 * Branch protection stores the five contexts as literal strings copied from the
 * workflow's job `name:` fields, and nothing on GitHub's side validates them against
 * reality. Renaming a job therefore leaves protection requiring a context no check will
 * ever report: every pull request sits `BLOCKED` forever, with no failing check to point
 * at, and the only clue is that green checks no longer add up to a merge. The converse
 * is quieter — a job nobody adds to protection runs green and gates nothing, which is
 * exactly how the schema, Docker and audit jobs spent several PRs advisory (T-015).
 *
 *   required = classic protection's contexts, plus any a ruleset adds
 *   reported = job names of the latest completed push run of ci.yml on this branch
 *
 * Either direction is a failure, and so is a required context that is no longer pinned
 * to the GitHub Actions app (any check could satisfy it).
 *
 * Run locally with `GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo node
 * scripts/protection-drift.mjs` — the token needs Administration read for the classic
 * protection endpoint; this script falls back to the branch endpoint, and fails loudly
 * rather than passing blind if neither is readable. CI runs the same command daily, on
 * changes to this file or its workflow, and on demand.
 */
const API = process.env.GITHUB_API_URL ?? "https://api.github.com";
const REPO = process.env.GITHUB_REPOSITORY;
const TOKEN = process.env.GITHUB_TOKEN;
// One branch, one workflow. This check exists for main's protection and ci.yml's jobs, so
// neither is a setting: a second workflow would need its own comparison, not an env var.
const BRANCH = "main";
const WORKFLOW = "ci.yml";
const ACTIONS_APP_ID = 15368;

/**
 * The two directions of drift, kept pure so it can be exercised without the API.
 * `missing` is the fatal one: protection waits for a check nothing reports.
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

/** Contexts the rulesets require, unioned with classic protection. Empty is normal. */
async function readRulesetContexts() {
  try {
    const rules = await apiGet(`/repos/${REPO}/rules/branches/${BRANCH}?per_page=100`);
    return rules.flatMap((rule) =>
      rule.type === "required_status_checks"
        ? (rule.parameters?.required_status_checks ?? []).map((check) => check.context)
        : [],
    );
  } catch {
    // Rulesets are an optional second layer; classic protection is what this repo uses,
    // and an unreadable ruleset list must not turn a clean check red.
    return [];
  }
}

async function readRequired() {
  // Admin read first: it is the only endpoint that shows the app pinning.
  try {
    const protection = await apiGet(
      `/repos/${REPO}/branches/${BRANCH}/protection/required_status_checks`,
    );
    return {
      contexts: protection.contexts ?? [],
      appIds: Object.fromEntries(
        (protection.checks ?? []).map((check) => [check.context, check.app_id]),
      ),
      pinned: Array.isArray(protection.checks) && protection.checks.length > 0,
    };
  } catch (error) {
    if (error.status !== 403 && error.status !== 404) throw error;
  }

  // GITHUB_TOKEN cannot be granted Administration read, so the branch endpoint is the
  // fallback. It reports the same contexts for a token with push access, without the
  // app ids — which is why an unpinned check is only reported when the first read worked.
  const branch = await apiGet(`/repos/${REPO}/branches/${BRANCH}`);
  if (!branch.protection?.enabled) {
    // Two different causes, one dangerous outcome: do not let either read as a pass.
    throw new Error(
      `cannot read ${BRANCH}'s required checks: the classic endpoint needs Administration read ` +
        `and the branch endpoint returns protection only to a token with push access, so either ` +
        `${BRANCH} is unprotected or this token cannot see the contexts. Neither is a pass.`,
    );
  }
  return {
    contexts: branch.protection.required_status_checks?.contexts ?? [],
    appIds: {},
    pinned: false,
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
    console.error("GITHUB_REPOSITORY and GITHUB_TOKEN must be set");
    process.exitCode = 2;
    return;
  }

  const [required, rulesetContexts, reported] = await Promise.all([
    readRequired(),
    readRulesetContexts(),
    readReported(),
  ]);

  const contexts = [...new Set([...required.contexts, ...rulesetContexts])];
  const { missing, extra } = diffProtection({ required: contexts, reported: reported.names });
  const unpinned = required.pinned
    ? required.contexts.filter((context) => required.appIds[context] !== ACTIONS_APP_ID)
    : [];

  console.log(`required (${BRANCH} protection): ${contexts.length ? contexts.join(" | ") : "(none)"}`);
  console.log(`reported (${WORKFLOW} run ${reported.run.id}, ${reported.run.head_sha?.slice(0, 7)}): ${reported.names.join(" | ")}`);
  console.log(`reported run: ${reported.run.html_url}`);
  if (!required.pinned) {
    console.log("note: app pinning not readable with this token; checked contexts only");
  }

  const problems = [];
  if (contexts.length === 0) {
    problems.push(`FAIL: ${BRANCH} requires no status checks; every pull request can merge`);
  }
  for (const context of missing) {
    problems.push(
      `FAIL: required context "${context}" is reported by no job — a pull request can never merge`,
    );
  }
  for (const context of extra) {
    problems.push(
      `FAIL: job "${context}" runs but is not required — a red run of it merges anyway`,
    );
  }
  for (const context of unpinned) {
    problems.push(
      `FAIL: required context "${context}" is not pinned to the GitHub Actions app (${ACTIONS_APP_ID})`,
    );
  }

  if (problems.length > 0) {
    problems.push(
      "Fix: update main's required status checks to the job `name:` fields in " +
        `${WORKFLOW} (or rename the job back), in the same change as the rename.`,
    );
    fail(problems);
    return;
  }

  console.log(`OK: ${contexts.length} required contexts all reported, and every job required`);
}

await main();
