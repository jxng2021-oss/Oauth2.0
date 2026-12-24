// Runs the OpenID Foundation conformance suite's OpenID Connect OP tests against the CI stack
// (job "4.2 OIDC conformance"). The suite is the certification tool OpenID Connect providers are
// tested with; it plays the relying party and checks the provider against the specs.
//
//   docker compose -f e2e/compose.yml -f e2e/conformance/compose.yml up -d --wait
//   npm run conformance --workspace e2e
//
// What it does:
//   1. registers a developer, one application with two confidential clients (the suite's "client"
//      and "client2"), and an end user, through AuthCore's own API;
//   2. creates an oidcc-test-plan in the suite through its REST API (the same one its
//      run-test-plan.py uses) and runs every module in it;
//   3. whenever a module waits on the front channel, drives the hosted login and consent in
//      Chromium, as a person would, and uploads a screenshot when the suite asks for one;
//   4. writes reports/conformance.md (also to the job summary), reports/conformance.json and the
//      suite's own HTML export of the plan.
//
// A regression gate: it fails when a module ends FAILED, BLOCKED or UNKNOWN unless that module is
// listed, with its reason, in known-gaps.json, and also when a listed module now passes, so the
// list only ever shrinks. WARNING and REVIEW results are reported but never fail the run.
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { Agent, fetch as suiteFetch } from "undici";
import pg from "pg";
import {
    API,
    HOSTED_UI,
    addClient,
    newUser,
    registerApp,
    resetRateLimits,
    signUp,
    type TestUser,
} from "../support/api";

const SUITE = process.env.CONFORMANCE_URL ?? "https://localhost.emobix.co.uk:8443";
const ALIAS = "authcore";
const REDIRECT_URI = `${SUITE}/test/a/${ALIAS}/callback`;
const SCOPES = "openid profile email phone address offline_access";
const MODULE_TIMEOUT_MS = 4 * 60_000;
const REPORTS = path.resolve(import.meta.dirname, "..", "reports");

// The suite's TLS front uses a self-signed certificate. Certificate checks are off for requests to
// the suite only (this dispatcher); every other connection in this process verifies as usual.
// nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification -- test-only runner; only the local suite container, whose certificate is self-signed
const suiteTls = new Agent({ connect: { rejectUnauthorized: false } });

// Plan variants: authorization code flow, discovery, statically registered clients. AuthCore
// advertises client_secret_post (not client_secret_basic), so that is the auth method under test.
const VARIANT = {
    client_auth_type: "client_secret_post",
    response_type: "code",
    response_mode: "default",
    client_registration: "static_client",
};

type ModuleResult = { module: string; id?: string; status: string; result: string; note?: string };

async function suite<T>(method: string, route: string, query: Record<string, string> = {}, body?: string): Promise<T> {
    const url = new URL(`/api/${route}`, SUITE);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const res = await suiteFetch(url, {
        method,
        body,
        dispatcher: suiteTls,
        headers:
            body === undefined ? {} : { "content-type": body.startsWith("data:") ? "text/plain" : "application/json" },
    });
    if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
}

async function waitForSuite() {
    for (let i = 0; i < 60; i++) {
        try {
            await suite("GET", "runner/available");
            return;
        } catch {
            await new Promise((r) => setTimeout(r, 5000));
        }
    }
    throw new Error(`conformance suite not reachable at ${SUITE}`);
}

type Visit = { outcome: "returned" | "error-page" | "stuck"; error?: string };

/** Moves one front-channel visit along: hosted login, consent, until the browser is back at the suite. */
async function drive(page: Page, url: string, user: TestUser): Promise<Visit> {
    await page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => undefined);
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
        const at = page.url();
        if (at.startsWith(SUITE)) {
            await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
            return { outcome: "returned" };
        }
        // AuthCore's own error page: shown, not redirected, when it cannot trust the redirect_uri
        // or the request is malformed. Expected in some modules; a blocker in the others.
        if (at.startsWith(`${API}/oauth/authorize`)) {
            const heading = page.getByText("Sign-in unavailable");
            if (await heading.isVisible().catch(() => false)) {
                const text = (
                    await page
                        .locator("body")
                        .innerText()
                        .catch(() => "")
                ).replace(/\s+/g, " ");
                return {
                    outcome: "error-page",
                    error: text.replace(/.*Sign-in unavailable\s*/, "").replace(/\s*AuthCore\s*$/, ""),
                };
            }
        }
        if (at.startsWith(`${HOSTED_UI}/login`)) {
            const email = page.getByPlaceholder("you@example.com");
            if (await email.isVisible().catch(() => false)) {
                await email.fill(user.email);
                await page.getByPlaceholder("••••••••").fill(user.password);
                await page.getByRole("button", { name: "Continue" }).click();
            }
        } else if (at.startsWith(`${HOSTED_UI}/choose-account`)) {
            // A second sign-in in the same module (same browser) offers the signed-in account.
            const account = page.getByRole("button").filter({ hasText: user.email });
            if (
                await account
                    .first()
                    .isVisible()
                    .catch(() => false)
            )
                await account.first().click();
        } else if (at.startsWith(`${HOSTED_UI}/consent`)) {
            const allow = page.getByRole("button", { name: /^Allow / });
            if (await allow.isVisible().catch(() => false)) await allow.click();
        }
        await page.waitForTimeout(500);
    }
    return { outcome: "stuck" };
}

/**
 * Uploads a screenshot for each image the module asks for (tests where the OP must show an error
 * page rather than redirect). Returns how many were uploaded.
 */
async function uploadRequestedImages(id: string, page: Page | undefined) {
    const log = await suite<Array<{ upload?: string; img?: string }>>("GET", `log/${id}`);
    let uploaded = 0;
    for (const entry of log.filter((e) => e.upload && !e.img)) {
        const png = page ? await page.screenshot().catch(() => undefined) : undefined;
        if (!png) continue;
        await suite(
            "POST",
            `log/${id}/images/${encodeURIComponent(entry.upload!)}`,
            {},
            `data:image/png;base64,${png.toString("base64")}`
        );
        uploaded++;
    }
    return uploaded;
}

async function runModule(
    browser: Browser,
    planId: string,
    module: { testModule: string; variant?: object },
    user: TestUser
): Promise<ModuleResult> {
    await resetRateLimits(); // dozens of logins in a row would otherwise hit the auth rate limit
    const query: Record<string, string> = { test: module.testModule, plan: planId };
    if (module.variant) query.variant = JSON.stringify(module.variant);
    const { id } = await suite<{ id: string }>("POST", "runner", query);

    // A fresh browser per module, so one module's session cannot leak into the next.
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const visited = new Set<string>();
    let page: Page | undefined;
    const started = Date.now();
    let blocked: string | undefined;
    try {
        for (;;) {
            // /api/info has the persisted lifecycle status; /api/runner has the live front-channel URLs.
            const { status } = await suite<{ status: string }>("GET", `info/${id}`);
            if (process.env.CONFORMANCE_DEBUG) console.log(`  ${module.testModule}: ${status}`);
            if (status === "CONFIGURED") await suite("POST", `runner/${id}`);
            if (status === "FINISHED" || status === "INTERRUPTED") break;
            if (Date.now() - started > MODULE_TIMEOUT_MS) {
                await suite("DELETE", `runner/${id}`).catch(() => undefined);
                break;
            }
            if (status === "WAITING") {
                const runner = await suite<{ browser?: { urls?: string[] } }>("GET", `runner/${id}`).catch(() => ({
                    browser: undefined,
                }));
                const next = (runner.browser?.urls ?? []).find((u) => !visited.has(u));
                if (next) {
                    visited.add(next);
                    page ??= await context.newPage();
                    const visit = await drive(page, next, user);
                    if (process.env.CONFORMANCE_DEBUG)
                        console.log(`  visit -> ${visit.outcome} at ${page.url().slice(0, 160)}`);
                    await suite("POST", `runner/browser/${id}/visit`, { url: next }).catch(() => undefined);
                    if (visit.outcome !== "returned") {
                        // Give the module a moment to ask for a screenshot of the error page (the
                        // expected outcome in negative tests); if it doesn't, the error page is what
                        // stopped an otherwise valid flow, so record that and stop the module.
                        await new Promise((r) => setTimeout(r, 3000));
                        if ((await uploadRequestedImages(id, page)) === 0) {
                            blocked = visit.error ?? `browser stuck at ${page.url().split("?")[0]}`;
                            await suite("DELETE", `runner/${id}`).catch(() => undefined);
                            break;
                        }
                    }
                    continue;
                }
                await uploadRequestedImages(id, page);
            }
            await new Promise((r) => setTimeout(r, 1000));
        }
    } finally {
        await context.close();
    }
    const done = await suite<{ status: string; result?: string }>("GET", `info/${id}`);
    if (blocked) return { module: module.testModule, id, status: done.status, result: "BLOCKED", note: blocked };
    const result = done.result ?? "UNKNOWN";
    // Name the conditions that failed (or warned), so the report explains itself.
    let note: string | undefined;
    if (result === "FAILED" || result === "WARNING") {
        const log = await suite<Array<{ result?: string; src?: string }>>("GET", `log/${id}`).catch(() => []);
        const level = result === "FAILED" ? "FAILURE" : "WARNING";
        note = [...new Set(log.filter((e) => e.result === level && e.src).map((e) => e.src))].join(", ");
    }
    return { module: module.testModule, id, status: done.status, result, note };
}

function report(planId: string, results: ModuleResult[]) {
    const count = (r: string) => results.filter((m) => m.result === r).length;
    const icon: Record<string, string> = {
        PASSED: "✅",
        WARNING: "⚠️",
        REVIEW: "👀",
        SKIPPED: "⏭️",
        FAILED: "❌",
        BLOCKED: "⛔",
    };
    const lines = [
        "## OpenID Connect conformance (OIDF suite v5.3.6)",
        "",
        `Plan \`oidcc-test-plan\` · ${Object.entries(VARIANT)
            .map(([k, v]) => `${k}=${v}`)
            .join(" · ")}`,
        "",
        `**${count("PASSED")} passed · ${count("WARNING")} warnings · ${count("REVIEW")} review · ${count("SKIPPED")} skipped · ${count("FAILED")} failed · ${count("BLOCKED")} blocked** of ${results.length} modules`,
        "",
        "BLOCKED: the provider refused a request the module needs to proceed (reason in Notes); the module was stopped.",
        "",
        "| Module | Result | Notes |",
        "| --- | --- | --- |",
        ...results.map(
            (m) => `| \`${m.module}\` | ${icon[m.result] ?? "❔"} ${m.result} | ${(m.note ?? "").replace(/\|/g, "/")} |`
        ),
        "",
        "Full logs: the `conformance` artifact (the suite's HTML export of the plan).",
    ];
    fs.mkdirSync(REPORTS, { recursive: true });
    const md = lines.join("\n") + "\n";
    fs.writeFileSync(path.join(REPORTS, "conformance.md"), md);
    fs.writeFileSync(
        path.join(REPORTS, "conformance.json"),
        JSON.stringify({ planId, variant: VARIANT, results }, null, 2)
    );
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
    console.log(md);
    return count("FAILED");
}

/**
 * The suite's OpenID Connect modules never send PKCE, and AuthCore requires it unless an internal
 * admin exempts a confidential client (POST /internal-admin/oauth-clients/:id/pkce, audited, with
 * a reason). Internal-admin sign-in has its own MFA that a test runner cannot and should not
 * script, so this test setup sets the same column directly in the throwaway CI database.
 */
async function exemptFromPkce(clientIds: string[]) {
    const db = new pg.Client({ connectionString: `postgresql://ci:ci@localhost:${process.env.CI_PG_PORT ?? 5432}/ci` });
    await db.connect();
    try {
        const { rowCount } = await db.query(
            "UPDATE oauth_clients SET pkce_required = false WHERE client_id = ANY($1) AND client_type = 'CONFIDENTIAL'",
            [clientIds]
        );
        if (rowCount !== clientIds.length)
            throw new Error(`expected to exempt ${clientIds.length} clients, updated ${rowCount}`);
    } finally {
        await db.end();
    }
}

async function main() {
    await waitForSuite();
    await resetRateLimits();

    const developer = await signUp(newUser("oidf-dev"));
    const app = await registerApp(developer, REDIRECT_URI, "CONFIDENTIAL", SCOPES);
    const second = await addClient(developer, app, {
        redirectUri: REDIRECT_URI,
        clientType: "CONFIDENTIAL",
        allowedScopes: SCOPES,
    });
    const user = newUser("oidf-user");
    await signUp(user);
    await exemptFromPkce([app.clientId, second.clientId]);

    // Signing keys are per application; discovery names the application's jwks_uri when asked
    // with a client_id (both clients share the application, so one URL serves both).
    const config = {
        alias: ALIAS,
        description: "AuthCore CI",
        server: { discoveryUrl: `${API}/.well-known/openid-configuration?client_id=${app.clientId}` },
        client: { client_id: app.clientId, client_secret: app.clientSecret },
        client2: { client_id: second.clientId, client_secret: second.clientSecret },
    };
    const plan = await suite<{ id: string; modules: Array<{ testModule: string; variant?: object }> }>(
        "POST",
        "plan",
        { planName: "oidcc-test-plan", variant: JSON.stringify(VARIANT) },
        JSON.stringify(config)
    );
    console.log(`plan ${plan.id}: ${plan.modules.length} modules`);

    const only = process.env.CONFORMANCE_ONLY?.split(",");
    const browser = await chromium.launch();
    const results: ModuleResult[] = [];
    try {
        const gaps = knownGaps();
        const attempt = (module: { testModule: string; variant?: object }) =>
            runModule(browser, plan.id, module, user).catch((err: Error): ModuleResult => ({
                module: module.testModule,
                status: "ERROR",
                result: "FAILED",
                note: `runner error: ${err.message}`,
            }));
        for (const module of plan.modules) {
            if (only && !only.includes(module.testModule)) continue;
            let r = await attempt(module);
            // One retry for an unexpected bad result, to ride out a transient glitch (in the suite,
            // the browser or the CI machine). The first attempt stays visible in the report, and a
            // module that fails twice still fails the gate.
            if (BAD.has(r.result) && !(r.module in gaps)) {
                console.log(`${r.result.padEnd(8)} ${r.module}${r.note ? ` (${r.note})` : ""}; retrying once`);
                const first = r;
                r = await attempt(module);
                r.note = [r.note, `retried: first attempt ${first.result}${first.note ? ` (${first.note})` : ""}`]
                    .filter(Boolean)
                    .join("; ");
            }
            console.log(`${r.result.padEnd(8)} ${r.module}${r.note ? ` (${r.note})` : ""}`);
            results.push(r);
        }
    } finally {
        await browser.close();
    }

    fs.mkdirSync(REPORTS, { recursive: true });
    const zip = await suiteFetch(new URL(`/api/plan/exporthtml/${plan.id}`, SUITE), { dispatcher: suiteTls }).catch(
        () => undefined
    );
    if (zip?.ok) fs.writeFileSync(path.join(REPORTS, "conformance-plan.zip"), Buffer.from(await zip.arrayBuffer()));

    report(plan.id, results);
    process.exitCode = gate(results, only) ? 0 : 1;
    await suiteTls.close();
}

const BAD = new Set(["FAILED", "BLOCKED", "UNKNOWN"]);

function knownGaps(): Record<string, string> {
    return JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "known-gaps.json"), "utf8")).modules;
}

// Compares the results with known-gaps.json; prints what is wrong and returns false if anything is.
function gate(results: ModuleResult[], only?: string[]): boolean {
    const gaps = knownGaps();
    const problems: string[] = [];
    for (const r of results) {
        // The note (failing checks or runner error) goes in the annotation, so the cause is readable
        // from the PR page without the job log.
        if (BAD.has(r.result) && !(r.module in gaps))
            problems.push(`${r.module}: ${r.result}, and it is not a known gap${r.note ? ` (${r.note})` : ""}`);
        if (!BAD.has(r.result) && r.module in gaps)
            problems.push(`${r.module}: now ${r.result}; remove it from known-gaps.json`);
    }
    const ran = new Set(results.map((r) => r.module));
    for (const m of Object.keys(gaps)) {
        if (!ran.has(m) && !only) problems.push(`${m}: listed in known-gaps.json but not in the plan`);
    }
    for (const p of problems) console.error(`::error title=OIDC conformance::${p}`);
    return problems.length === 0;
}

await main();
