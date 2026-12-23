// Decides what CI runs (the "plan" job in .github/workflows/ci.yml).
//
// Pull requests run only the workspaces they touch, plus anything that depends on a touched
// workspace (e.g. a change to @authcore/sdk also rebuilds its dependents). Pushes to main, manual
// runs, and changes to shared files (lockfile, root package.json, tsconfig.base.json, CI itself)
// run everything.
//
// Usage: node .github/scripts/ci-plan.mjs [baseRef]
//   baseRef: commit to diff against (PR base). Omit to run everything.
// Writes JSON matrices to $GITHUB_OUTPUT when set, and always prints them.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SHARED = [/^package(-lock)?\.json$/, /^tsconfig\.base\.json$/, /^\.github\//];

const root = process.cwd();
const workspaces = ["apps", "packages"].flatMap((dir) =>
    readdirSync(join(root, dir), { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(join(root, dir, d.name, "package.json")))
        .map((d) => {
            const path = `${dir}/${d.name}`;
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
        }),
);

const base = process.argv[2];
let changedFiles = null; // null = run everything
if (base) {
    changedFiles = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" })
        .split("\n").filter(Boolean);
    if (changedFiles.some((f) => SHARED.some((re) => re.test(f)))) changedFiles = null;
}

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
    test: JSON.stringify(pick("test")),
    build: JSON.stringify(pick("build")),
    docker: JSON.stringify(pick("docker")),
    server_path: server?.path ?? "",
    run_server: String(Boolean(server && selected.has(server.name))),
    run_migrations: String(Boolean(server && migrationsChanged)),
    scope: changedFiles === null ? "everything" : `changed: ${[...selected].join(", ") || "none"}`,
};

for (const [k, v] of Object.entries(outputs)) {
    console.log(`${k}=${v}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
}
