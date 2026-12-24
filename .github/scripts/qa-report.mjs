// One QA summary for the whole run: the status of every stage job, test totals from each
// summary.json the test jobs wrote (see test-report.mjs), server coverage against its target,
// and the conformance results. Written to the job summary of the "QA report" job.
// Usage: node qa-report.mjs <artifacts dir>   (with NEEDS = toJSON(needs) in the environment)
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

const dir = process.argv[2] ?? "artifacts";

function* walk(d) {
    if (!existsSync(d)) return;
    for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) yield* walk(p);
        else yield p;
    }
}

const files = [...walk(dir)];
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
// Exact names only: the artifacts also hold files like coverage-summary.json, which are not test
// summaries (reading one as a summary crashed this script).
const summaries = files
    .filter((p) => basename(p) === "summary.json")
    .map(read)
    .filter((s) => typeof s.title === "string" && Array.isArray(s.rows))
    .sort((a, b) => a.title.localeCompare(b.title));
const conformance = files
    .filter((p) => basename(p) === "conformance.json")
    .map(read)
    .find((c) => Array.isArray(c.results));

const icon = { success: "✅", failure: "❌", cancelled: "⏹️", skipped: "⏭️" };
const needs = JSON.parse(process.env.NEEDS ?? "{}");
const md = ["## QA report", "", "| Stage | Result |", "|---|---|"];
for (const [job, { result }] of Object.entries(needs)) md.push(`| ${job} | ${icon[result] ?? "❔"} ${result} |`);

md.push("", "### Tests", "", "| Job | Tests | Failed | Skipped |", "|---|---:|---:|---:|");
let total = 0;
let failed = 0;
for (const s of summaries) {
    const t = s.rows.reduce((n, r) => n + r.tests, 0);
    const f = s.rows.reduce((n, r) => n + r.failed, 0);
    total += t;
    failed += f;
    md.push(`| ${s.title} | ${t} | ${f ? `❌ ${f}` : "0"} | ${s.rows.reduce((n, r) => n + r.skipped, 0)} |`);
}
md.push(`| **All** | **${total}** | **${failed}** | |`);

const withCoverage = summaries.find((s) => s.coverage);
if (withCoverage) {
    const { coverage, target } = withCoverage;
    md.push(
        "",
        `### Coverage (${withCoverage.title}, target ${target}%)`,
        "",
        "| Lines | Statements | Branches | Functions |",
        "|---:|---:|---:|---:|"
    );
    md.push(`| ${coverage.lines}% | ${coverage.statements}% | ${coverage.branches}% | ${coverage.functions}% |`);
}

if (conformance) {
    const count = {};
    for (const r of conformance.results) count[r.result] = (count[r.result] ?? 0) + 1;
    md.push(
        "",
        "### OpenID Connect conformance (gate: known gaps in e2e/conformance/known-gaps.json)",
        "",
        Object.entries(count)
            .map(([k, v]) => `${k}: ${v}`)
            .join(" · ")
    );
}

const text = md.join("\n") + "\n";
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
