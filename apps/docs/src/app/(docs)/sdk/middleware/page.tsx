import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, H3, Table } from "@/components/content";

export const metadata: Metadata = { title: "Express middleware" };

export default function Page() {
    return (
        <DocPage
            title="Express middleware"
            lead="Protect routes with one middleware that understands both browser sessions and bearer tokens, then narrow access with scope, permission and role guards."
        >
            <H2>requireAuth and optionalAuth</H2>
            <p>On every request, these look for credentials in this order and use the first match:</p>
            <ol>
                <li>An <code>Authorization: Bearer &lt;token&gt;</code> header, or a plain <code>authcore_access_token</code> cookie. Verified as-is.</li>
                <li>Otherwise, the encrypted <code>authcore_session</code> cookie from <code>establishSession()</code>. It&apos;s decrypted, verified, and refreshed if the access token inside is expired or about to expire.</li>
            </ol>
            <Code>{`import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

app.get("/profile", requireAuth(authcore), (req, res) => {
    res.json(req.authcore); // verified access-token claims
});

app.get("/home", optionalAuth(authcore), (req, res) => {
    res.json({ signedIn: Boolean(req.authcore) });
});`}</Code>
            <Table
                head={["Middleware", "When nothing matches"]}
                rows={[
                    [<code key="1">requireAuth(authcore)</code>, "Rejects with UnauthorizedError (401). Alias: auth(authcore)."],
                    [<code key="2">optionalAuth(authcore)</code>, "Continues with req.authcore undefined."],
                ]}
            />

            <H3>What gets attached to req</H3>
            <Table
                head={["Property", "Set when"]}
                rows={[
                    [<code key="1">req.authcore</code>, "Always, on success. The access-token claims: sub, clientId, aud, iss, scope, role, iat, exp."],
                    [<code key="2">req.authcoreSession</code>, "Only when the match came from the session cookie. The full token set."],
                    [<code key="3">req.authcoreEffectiveAccess</code>, "After requirePermission / requireRole has run. { roles, permissions }."],
                ]}
            />

            <H2>requireScope</H2>
            <p>Requires every listed OAuth scope on the access token. Mount it after <code>requireAuth</code>.</p>
            <Code>{`import { requireAuth, requireScope } from "@authcore/sdk/middleware";

app.post("/admin/settings", requireAuth(authcore), requireScope(authcore, "admin"), handler);`}</Code>

            <H2>requirePermission and requireRole</H2>
            <p>
                Check the roles and permissions you defined for your application in the console. Both resolve the
                user&apos;s access once per request and share the result.
            </p>
            <Code>{`import { requireAuth, requirePermission, requireRole } from "@authcore/sdk/middleware";

// Needs ALL of the listed permissions
app.post("/billing/refund", requireAuth(authcore), requirePermission(authcore, "billing.refund"), handler);

// Needs ANY of the listed roles
app.get("/admin", requireAuth(authcore), requireRole(authcore, "admin", "owner"), handler);`}</Code>
            <p>More in <a href="/guides/roles-permissions">Roles &amp; permissions</a>.</p>

            <H2>Error handling</H2>
            <p>Mount <code>authcoreErrorHandler()</code> once, after your routes, to turn SDK errors into JSON responses:</p>
            <Code>{`import { authcoreErrorHandler } from "@authcore/sdk/middleware";

app.use(authcoreErrorHandler()); // { error: "unauthorized", message: "…" } with 401, 403, …`}</Code>
            <p>See <a href="/sdk/errors">Errors</a> for the status of each error code.</p>

            <H2>Full reference</H2>
            <Table
                head={["Export", "Purpose"]}
                rows={[
                    [<code key="1">requireAuth / auth</code>, "Require a valid token or session."],
                    [<code key="2">optionalAuth</code>, "Use a token or session if present."],
                    [<code key="3">requireScope</code>, "Require OAuth scopes."],
                    [<code key="4">requirePermission</code>, "Require all listed permissions."],
                    [<code key="5">requireRole</code>, "Require any listed role."],
                    [<code key="6">establishSession</code>, "Start a cookie session from a token set."],
                    [<code key="7">destroySession</code>, "Clear the cookie (no revocation)."],
                    [<code key="8">logout</code>, "Revoke tokens, then clear the cookie."],
                    [<code key="9">verifyWebhook</code>, "Verify signed webhook deliveries."],
                    [<code key="10">authcoreErrorHandler</code>, "Map SDK errors to HTTP responses."],
                ]}
            />
            <Callout kind="note">
                Error classes are re-exported from <code>@authcore/sdk/middleware</code> too, so you can use
                <code>instanceof</code> checks without a second import.
            </Callout>
        </DocPage>
    );
}
