// Decides what CI runs (the "plan" job in .github/workflows/ci.yml).
//
// Pull requests run only the workspaces they touch, plus anything that depends on a touched
// workspace (e.g. a change to @authcore/sdk also rebuilds its dependents). Pushes to main, manual
// runs, and changes to shared files (lockfile, root package.json, tsconfig.base.json, CI itself)
// run everything.
//
// The slow system suites (Playwright, OIDC conformance, ZAP) run on a pull request only when it
// changes code that can break the auth flow (AUTH_CRITICAL below) or carries the "full-ci" label;
// pushes to main, manual runs and the nightly schedule always run them.
//
// Usage: node .github/scripts/ci-plan.mjs [baseRef]
//   baseRef: commit to diff against (PR base). Omit to run everything.
// Writes JSON matrices to $GITHUB_OUTPUT when set, and always prints them.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SHARED = [/^package(-lock)?\.json$/, /^tsconfig\.base\.json$/, /^\.github\//];

// Changes here can break login, tokens, sessions or the OIDC surface: run the slow suites.
const AUTH_CRITICAL = [
    /^packages\/server\/src\/(oauth|token|users|session|keys|discovery|middleware|security|passkeys|sso|identity|password|email|clients|applications|lib)\//,
    /^packages\/server\/src\/index\.ts$/,
    /^packages\/server\/prisma\//,
    /^packages\/server\/(package\.json|Dockerfile)$/,
    /^packages\/authcore-sdk\//,
    /^apps\/(oauth|accounts)\//,
    /^e2e\//,
];

function prLabels() {
    try {
        const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"));
        return (event.pull_request?.labels ?? []).map((l) => l.name);
    } catch {
        return [];
    }
}

const root = process.cwd();
// apps/* and packages/*, plus the top-level e2e workspace (browser tests and conformance runner).
const workspacePaths = [
    ...["apps", "packages"].flatMap((dir) =>
        readdirSync(join(root, dir), { withFileTypes: true })
            .filter((d) => d.isDirectory() && existsSync(join(root, dir, d.name, "package.json")))
            .map((d) => ({ dir, name: d.name }))
    ),
    ...(existsSync(join(root, "e2e", "package.json")) ? [{ dir: "", name: "e2e" }] : []),
];
const workspaces = workspacePaths.map((d) => {
            const path = d.dir ? `${d.dir}/${d.name}` : d.name;
            const pkg = JSON.parse(readFileSync(join(root, path, "package.json"), "utf8"));
            const has = (f) => existsSync(join(root, path, f));
            return {
                name: d.name,
                path,
                pkgName: pkg.name,
                deps: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }),
                next: Boolean(pkg.dependencies?.next),
                lint: ["eslint.config.mjs", "eslint.config.js", "eslint.config.ts"].some(has),
                typecheck: has("tsconfig.json"),
                build: Boolean(pkg.scripts?.build),
                test: Boolean(pkg.scripts?.test),
                docker: has("Dockerfile"),
                prisma: has("prisma/schema.prisma"),
            };
        });

const base = process.argv[2];
let changedFiles = null; // null = run everything
let diffFiles = [];
if (base) {
    diffFiles = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" })
        .split("\n").filter(Boolean);
    changedFiles = diffFiles;
    if (changedFiles.some((f) => SHARED.some((re) => re.test(f)))) changedFiles = null;
}
const fullCiLabel = prLabels().includes("full-ci");
// Migration files added by this PR (squawk lints only these; old migrations already ran in prod).
const newMigrations = base
    ? execFileSync("git", ["diff", "--name-only", "--diff-filter=A", `${base}...HEAD`, "--", "*.sql"], { encoding: "utf8" })
          .split("\n").filter((f) => /\/prisma\/migrations\/.+\.sql$/.test(f))
    : [];

let selected;
if (changedFiles === null) {
    selected = new Set(workspaces.map((w) => w.name));
} else {
    selected = new Set(workspaces.filter((w) => changedFiles.some((f) => f.startsWith(w.path + "/"))).map((w) => w.name));
    // Pull in dependents until nothing new is added.
    for (let grew = true; grew;) {
        grew = false;
        for (const w of workspaces) {
            if (selected.has(w.name)) continue;
            const dependsOnSelected = workspaces.some((d) => selected.has(d.name) && w.deps.includes(d.pkgName));
            if (dependsOnSelected) { selected.add(w.name); grew = true; }
        }
    }
}

const pick = (flag) => workspaces
    .filter((w) => selected.has(w.name) && w[flag])
    .map(({ name, path, next, prisma }) => ({ name, path, next, prisma }));

const server = workspaces.find((w) => w.prisma);
const migrationsChanged = changedFiles === null || (server && changedFiles.some((f) => f.startsWith(`${server.path}/prisma/`)));

const outputs = {
    check: JSON.stringify(pick("typecheck").map((w) => ({ ...w, lint: workspaces.find((x) => x.name === w.name).lint }))),
    lint: JSON.stringify(pick("lint")),
    test: JSON.stringify(pick("test")),
    build: JSON.stringify(pick("build")),
    docker: JSON.stringify(pick("docker")),
    server_path: server?.path ?? "",
    run_server: String(Boolean(server && selected.has(server.name))),
    run_migrations: String(Boolean(server && migrationsChanged)),
    run_slow: String(!base || fullCiLabel || diffFiles.some((f) => AUTH_CRITICAL.some((re) => re.test(f)))),
    new_migrations: newMigrations.join(" "),
    scope: changedFiles === null ? "everything" : `changed: ${[...selected].join(", ") || "none"}`,
};

for (const [k, v] of Object.entries(outputs)) {
    console.log(`${k}=${v}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
}
