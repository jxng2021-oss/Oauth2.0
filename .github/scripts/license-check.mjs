// Licence policy for production dependencies (job "3.5 Licence policy").
// Walks the installed production dependency tree (npm ls --omit=dev) and checks each package's
// declared licence (an SPDX expression) against the allowlist below. Fails on anything else,
// including packages that declare no licence, unless the package is listed in EXCEPTIONS.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Permissive licences, plus MPL-2.0 (file-level copyleft: fine for unmodified dependencies).
const ALLOWED = new Set([
    "MIT",
    "MIT-0",
    "ISC",
    "0BSD",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "Apache-2.0",
    "BlueOak-1.0.0",
    "CC0-1.0",
    "CC-BY-4.0",
    "Unlicense",
    "Python-2.0",
    "MPL-2.0",
    "WTFPL",
    "Zlib",
    "BSD-3-Clause-Clear",
]);
// name -> reason. Only for packages whose metadata is wrong or missing, or whose licence was
// reviewed by hand and accepted for this specific use.
const EXCEPTIONS = {
    "webgl-constants": "MIT per its LICENSE file; package.json omits the field (checked 2026-12-23)",
};
// Name prefixes accepted with a reason (platform-specific binary packages share one decision).
const PREFIX_EXCEPTIONS = {
    "@img/sharp-": "libvips is LGPL-3.0, dynamically linked as an unmodified prebuilt binary: allowed",
};

const tree = JSON.parse(
    execFileSync("npm", ["ls", "--omit=dev", "--all", "--json", "--long"], {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        shell: process.platform === "win32",
    })
);

const seen = new Map(); // name@version -> { license, path }
(function walk(node) {
    for (const [name, dep] of Object.entries(node.dependencies ?? {})) {
        if (!dep.version || !dep.path) continue;
        if (dep.resolved?.startsWith("file:") || !dep.path.includes("node_modules")) {
            walk(dep); // a workspace of this repo: check its dependencies, not the workspace itself
            continue;
        }
        const key = `${name}@${dep.version}`;
        if (seen.has(key)) continue;
        let license = dep.license;
        if (license === undefined) {
            try {
                const pkg = JSON.parse(readFileSync(join(dep.path, "package.json"), "utf8"));
                license = pkg.license ?? pkg.licenses?.map((l) => l.type ?? l).join(" OR ");
            } catch {
                /* unreadable: treated as unknown */
            }
        }
        if (license && typeof license === "object") license = license.type;
        seen.set(key, { name, license: license ?? "UNKNOWN" });
        walk(dep);
    }
})(tree);

// An SPDX expression passes if any OR-branch has every AND-term allowed.
const allowed = (expr) =>
    expr
        .replace(/[()]/g, " ")
        .split(/\s+OR\s+/i)
        .some((branch) =>
            branch.split(/\s+AND\s+/i).every((term) => ALLOWED.has(term.trim().replace(/\s+WITH\s+.*/i, "")))
        );

const counts = {};
const violations = [];
for (const [key, { name, license }] of seen) {
    counts[license] = (counts[license] ?? 0) + 1;
    if (EXCEPTIONS[name] || Object.keys(PREFIX_EXCEPTIONS).some((p) => name.startsWith(p))) continue;
    if (!allowed(String(license))) violations.push(`${key}: ${license}`);
}

const md = [
    "### 3.5 Licence policy",
    "",
    `${seen.size} production packages checked.`,
    "",
    "| Licence | Packages |",
    "|---|---:|",
    ...Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .map(([l, n]) => `| ${l} | ${n} |`),
    "",
];
if (violations.length) md.push("**Not allowed by policy:**", "", ...violations.map((v) => `- ${v}`), "");
const text = md.join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
if (violations.length) {
    console.error(`${violations.length} package(s) violate the licence policy.`);
    process.exit(1);
}
