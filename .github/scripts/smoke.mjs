// API smoke test, run by CI against a freshly migrated server (and reusable against staging).
// Usage: node .github/scripts/smoke.mjs [baseUrl]   (default http://localhost:4000)
//
// Checks the things that must hold for any AuthCore deployment: it is up and connected to its
// stores, it publishes a valid OIDC discovery document with PKCE, and its auth boundaries answer
// with the right errors (unknown client, malformed token request, missing session).
// Uses only Node's built-in fetch; exits non-zero on the first failed check.

const base = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? "http://localhost:4000").replace(/\/$/, "");
let failures = 0;

async function check(name, fn) {
    try {
        await fn();
        console.log(`  ✓ ${name}`);
    } catch (err) {
        failures += 1;
        console.log(`  ✗ ${name}\n      ${err.message}`);
    }
}

function expect(cond, message) {
    if (!cond) throw new Error(message);
}

async function get(path, init) {
    const res = await fetch(base + path, { redirect: "manual", ...init });
    const text = await res.text();
    let json;
    try {
        json = JSON.parse(text);
    } catch {
        /* not JSON */
    }
    return { res, json, text };
}

async function waitForServer(timeoutMs = 90_000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        try {
            const res = await fetch(`${base}/health/liveness`);
            if (res.ok) return;
        } catch {
            /* not listening yet */
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`server at ${base} did not come up within ${timeoutMs / 1000}s`);
}

console.log(`Smoke testing ${base}`);
await waitForServer();

console.log("Health");
await check("GET /health is healthy, with database and Redis connected", async () => {
    const { res, json } = await get("/health");
    expect(res.status === 200, `status ${res.status}`);
    expect(json?.status === "healthy", `status field ${JSON.stringify(json?.status)}`);
    expect(json?.database === true, "database not connected");
    expect(json?.redis === true, "redis not connected");
});
await check("GET /health/readiness is ready", async () => {
    const { res, json } = await get("/health/readiness");
    expect(res.status === 200 && json?.ready === true, `status ${res.status}, body ${JSON.stringify(json)}`);
});

console.log("OpenID Connect discovery");
await check("discovery document is complete and requires PKCE S256", async () => {
    const { res, json } = await get("/.well-known/openid-configuration");
    expect(res.status === 200, `status ${res.status}`);
    for (const key of [
        "issuer",
        "authorization_endpoint",
        "token_endpoint",
        "userinfo_endpoint",
        "revocation_endpoint",
    ]) {
        expect(typeof json?.[key] === "string" && json[key].length > 0, `missing ${key}`);
    }
    expect(json.response_types_supported?.includes("code"), "response_types_supported lacks code");
    expect(json.code_challenge_methods_supported?.includes("S256"), "PKCE S256 not supported");
    expect(json.id_token_signing_alg_values_supported?.includes("RS256"), "RS256 not advertised");
});

console.log("Auth boundaries");
await check("JWKS for an unknown client is a JSON 404", async () => {
    const { res, json } = await get("/clients/does-not-exist/keys/.well-known/jwks.json");
    expect(res.status === 404, `status ${res.status}`);
    expect(json?.error === "client_not_found", `error ${JSON.stringify(json?.error)}`);
});
await check("token endpoint rejects a malformed request with invalid_request", async () => {
    const { res, json } = await get("/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=authorization_code&code=bogus",
    });
    expect(res.status === 400, `status ${res.status}`);
    expect(json?.error === "invalid_request", `error ${JSON.stringify(json?.error)}`);
});
await check("a protected route requires a session", async () => {
    const { res } = await get("/users/me");
    expect(res.status === 401, `status ${res.status}`);
});
await check("security headers are set", async () => {
    const { res } = await get("/health");
    expect(res.headers.get("x-content-type-options") === "nosniff", "missing X-Content-Type-Options: nosniff");
    expect(res.headers.has("content-security-policy"), "missing Content-Security-Policy");
    expect(res.headers.has("strict-transport-security"), "missing Strict-Transport-Security");
});

if (failures > 0) {
    console.log(`\n${failures} smoke check(s) failed`);
    process.exit(1);
}
console.log("\nAll smoke checks passed");
