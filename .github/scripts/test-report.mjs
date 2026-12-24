// Writes a test summary (counts per JUnit file, failures, optional coverage vs target) to the job
// summary, and a machine-readable copy next to the first report for the QA report job.
// Usage: node test-report.mjs "<title>" <junit.xml>... [--coverage coverage-summary.json --target 80]
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const args = process.argv.slice(2);
const title = args.shift();
const flag = (name) => {
    const i = args.indexOf(name);
    if (i === -1) return undefined;
    const [v] = args.splice(i, 2).slice(1);
    return v;
};
const coverageFile = flag("--coverage");
const target = Number(flag("--target") ?? 0);

const attr = (tag, name) => Number(tag.match(new RegExp(`${name}="([\\d.]+)"`))?.[1] ?? 0);
const rows = [];
const failures = [];
for (const file of args) {
    if (!existsSync(file)) {
        rows.push({ suite: basename(file, ".xml"), tests: 0, failed: 0, skipped: 0, time: 0, missing: true });
        continue;
    }
    const xml = readFileSync(file, "utf8");
    const root = xml.match(/<testsuites[^>]*>/)?.[0] ?? "";
    const skipped = (xml.match(/<skipped/g) ?? []).length;
    rows.push({
        suite: basename(file, ".xml"),
        tests: attr(root, "tests"),
        failed: attr(root, "failures") + attr(root, "errors"),
        skipped,
        time: attr(root, "time"),
    });
    for (const m of xml.matchAll(/<testcase[^>]*name="([^"]*)"[^>]*classname="([^"]*)"[^>]*>\s*<failure/g)) {
        failures.push(`${m[2]} › ${m[1]}`);
    }
    for (const m of xml.matchAll(/<testcase[^>]*classname="([^"]*)"[^>]*name="([^"]*)"[^>]*>\s*<failure/g)) {
        failures.push(`${m[1]} › ${m[2]}`);
    }
}

let coverage;
if (coverageFile && existsSync(coverageFile)) {
    const total = JSON.parse(readFileSync(coverageFile, "utf8")).total;
    coverage = Object.fromEntries(["lines", "statements", "branches", "functions"].map((k) => [k, total[k].pct]));
}

const md = [`### ${title}`, "", "| Suite | Tests | Failed | Skipped | Time |", "|---|---:|---:|---:|---:|"];
for (const r of rows) {
    md.push(
        r.missing
            ? `| ${r.suite} | — | — | — | not run |`
            : `| ${r.suite} | ${r.tests} | ${r.failed ? `❌ ${r.failed}` : "0"} | ${r.skipped} | ${r.time.toFixed(1)}s |`
    );
}
if (failures.length) md.push("", "**Failures**", "", ...[...new Set(failures)].map((f) => `- ${f}`));
if (coverage) {
    md.push("", `**Coverage** (target ${target}%)`, "", "| Metric | % | Progress to target |", "|---|---:|---|");
    for (const [k, v] of Object.entries(coverage)) {
        const filled = Math.max(0, Math.min(20, Math.round((v / target) * 20)));
        md.push(`| ${k} | ${v.toFixed(1)} | \`${"█".repeat(filled)}${"░".repeat(20 - filled)}\` |`);
    }
}
md.push("");

const text = md.join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
const first = args.find(existsSync);
if (first)
    writeFileSync(
        join(dirname(first), "summary.json"),
        JSON.stringify({ title, rows, failures, coverage, target }, null, 2)
    );
