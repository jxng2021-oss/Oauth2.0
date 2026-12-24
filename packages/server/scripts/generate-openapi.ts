// Generates packages/server/openapi.json from the Express route declarations.
//
// Usage:  npx tsx scripts/generate-openapi.ts          (writes openapi.json)
//         npx tsx scripts/generate-openapi.ts --check  (exits 1 if openapi.json is out of date)
//
// How: parses src/index.ts and every *.routes.ts with the TypeScript compiler (no server start,
// no database), follows app.use("/prefix", router) and router.use("/:id/sub", subRouter) mounts,
// and records each route's method, full path, path parameters and middleware chain. Router-wide
// middleware (router.use(authenticate, ...)) is applied to every route of that router.
//
// What it covers: the complete surface of the API (every method + path), which routes require a
// session (`authenticate`) or internal-admin rights, and the rate-limit tier. It does not describe
// request/response bodies: validation lives inside the controllers, not in route-level schemas.
// CI uses it for (a) "spec up to date", (b) breaking-change detection (removed or renamed
// endpoints), and (c) as the endpoint list for the ZAP API scan.

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "src");
const outFile = join(root, "openapi.json");
const METHODS = new Set(["get", "post", "put", "patch", "delete"]);

// seq = declaration order within the file: Express tries routes and mounted routers in that order.
type RouteDecl = { seq: number; method: string; path: string; middleware: string[]; wideBefore: string[] };
type Mount = { seq: number; path: string; router: string; wideBefore: string[] };
type RouterInfo = { file: string; routes: RouteDecl[]; mounts: Mount[]; wide: string[] };

const routers = new Map<string, RouterInfo>(); // exported router name -> declarations
let seq = 0;

function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) return name === "__tests__" || name === "generated" ? [] : walk(p);
        return p.endsWith(".routes.ts") || p === join(srcDir, "index.ts") ? [p] : [];
    });
}

// The name of a middleware/handler argument: `authenticate`, `rateLimitByIp("auth")` -> rateLimitByIp:auth,
// `authController.login` -> authController.login.
function argName(node: ts.Expression): string {
    if (ts.isIdentifier(node)) return node.text;
    if (ts.isPropertyAccessExpression(node)) return node.getText();
    if (ts.isCallExpression(node)) {
        const callee = node.expression.getText();
        const first = node.arguments[0];
        return first && ts.isStringLiteralLike(first) ? `${callee}:${first.text}` : callee;
    }
    // An inline function has no name. Don't use its source text: that includes the checkout's line
    // endings (CRLF on Windows, LF on Linux), which made the spec differ between machines.
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return "(inline middleware)";
    return node.getText().replace(/\s+/g, " ").slice(0, 40);
}

for (const file of walk(srcDir)) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const local = new Map<string, RouterInfo>();
    const isIndex = file === join(srcDir, "index.ts");

    source.forEachChild(function visit(node) {
        // export const fooRoutes = Router(...)  /  const app = express()
        if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.initializer &&
            ts.isCallExpression(node.initializer)
        ) {
            const callee = node.initializer.expression.getText();
            if (callee === "Router" || callee === "express.Router" || (isIndex && callee === "express")) {
                local.set(node.name.text, { file, routes: [], mounts: [], wide: [] });
            }
        }
        // receiver.method(...args)
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            ts.isIdentifier(node.expression.expression)
        ) {
            const info = local.get(node.expression.expression.text);
            const method = node.expression.name.text;
            const args = [...node.arguments];
            if (info && (METHODS.has(method) || method === "use")) {
                const hasPath = args[0] && ts.isStringLiteralLike(args[0]);
                const path = hasPath ? (args.shift() as ts.StringLiteralLike).text : "";
                const names = args.map(argName);
                if (method === "use") {
                    // Mounting a router (identifier that is a known/imported router) vs. middleware.
                    const routerArgs = names.filter((n) => /Routes?$|Route$/.test(n));
                    const mw = names.filter((n) => !/Routes?$|Route$/.test(n));
                    // Express applies router.use(mw) only to routes and mounts declared after it.
                    for (const r of routerArgs)
                        info.mounts.push({ seq: seq++, path, router: r, wideBefore: [...info.wide, ...mw] });
                    if (!hasPath && routerArgs.length === 0) info.wide.push(...mw);
                } else if (hasPath) {
                    info.routes.push({
                        seq: seq++,
                        method,
                        path,
                        middleware: names.slice(0, -1),
                        wideBefore: [...info.wide],
                    });
                }
            }
        }
        node.forEachChild(visit);
    });

    for (const [name, info] of local) routers.set(isIndex && name === "app" ? "__app__" : name, info);
}

const app = routers.get("__app__");
if (!app) throw new Error("Could not find the Express app in src/index.ts");

type Op = { method: string; path: string; middleware: string[]; source: string };
const ops: Op[] = [];
const join2 = (a: string, b: string) => (a.replace(/\/$/, "") + "/" + b.replace(/^\//, "")).replace(/\/$/, "") || "/";

function collect(info: RouterInfo, prefix: string, inherited: string[], seen: Set<RouterInfo>) {
    if (seen.has(info)) return;
    const next = new Set(seen).add(info);
    const items = [...info.routes, ...info.mounts].sort((a, b) => a.seq - b.seq);
    for (const item of items) {
        if ("method" in item) {
            ops.push({
                method: item.method,
                path: join2(prefix, item.path),
                middleware: [...inherited, ...item.wideBefore, ...item.middleware],
                source: relative(root, info.file).replaceAll("\\", "/"),
            });
            continue;
        }
        const child = routers.get(item.router);
        if (!child) throw new Error(`Router ${item.router} mounted in ${relative(root, info.file)} was not found`);
        collect(child, join2(prefix, item.path), [...inherited, ...item.wideBefore], next);
    }
}
collect(app, "", [], new Set());

const toOpenApiPath = (p: string) => p.replace(/:(\w+)/g, "{$1}");
const paths: Record<string, Record<string, unknown>> = {};
const shadowed: string[] = [];
for (const op of [...ops].sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method) || ops.indexOf(a) - ops.indexOf(b)
)) {
    const path = toOpenApiPath(op.path);
    if (paths[path]?.[op.method]) {
        shadowed.push(
            `${op.method.toUpperCase()} ${op.path} (${op.source}) is never reached: an earlier declaration handles it`
        );
        continue;
    }
    const params = [...op.path.matchAll(/:(\w+)/g)].map((m) => ({
        name: m[1],
        in: "path",
        required: true,
        schema: { type: "string" },
    }));
    const authenticated = op.middleware.some((m) => /^(authenticate|requireInternalAdmin|authenticateAdmin)/.test(m));
    const rateLimit = op.middleware.filter((m) => m.startsWith("rateLimit")).map((m) => m.replace(/^rateLimitBy/, ""));
    const tag =
        op.path
            .split("/")
            .filter(Boolean)[0]
            ?.replace(/^\.well-known$/, "discovery") ?? "root";
    paths[path] ??= {};
    paths[path][op.method] = {
        operationId: `${op.method}_${op.path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "root"}`,
        tags: [tag],
        ...(params.length ? { parameters: params } : {}),
        ...(authenticated ? { security: [{ sessionCookie: [] }] } : { security: [] }),
        responses: { default: { description: "See the controller for response shapes." } },
        "x-middleware": op.middleware,
        ...(rateLimit.length ? { "x-rate-limit": rateLimit } : {}),
        "x-source": op.source,
    };
}

const spec = {
    openapi: "3.1.0",
    info: {
        title: "AuthCore API",
        version: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
        description:
            "Generated from the Express route declarations by scripts/generate-openapi.ts. Lists every endpoint, its path parameters, whether it needs a session, and its rate-limit tier. Request and response bodies are not described (validation happens in the controllers).",
    },
    servers: [{ url: "http://localhost:4000" }],
    components: {
        securitySchemes: {
            sessionCookie: {
                type: "apiKey",
                in: "cookie",
                name: "session_token",
                description: "AuthCore session cookie, set by /users/login.",
            },
        },
    },
    paths,
};

const json = JSON.stringify(spec, null, 2) + "\n";
const count = ops.length - shadowed.length;
for (const s of shadowed) console.warn(`warning: ${s}`);
if (process.argv.includes("--check")) {
    let current = "";
    try {
        current = readFileSync(outFile, "utf8");
    } catch {
        /* missing */
    }
    if (current.replace(/\r\n/g, "\n") !== json) {
        console.error("openapi.json is out of date. Run: npm run openapi -w packages/server");
        process.exit(1);
    }
    console.log(`openapi.json is up to date (${count} operations).`);
} else {
    writeFileSync(outFile, json);
    console.log(`Wrote ${relative(process.cwd(), outFile)} (${count} operations).`);
}
