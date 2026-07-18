"use client"

import { DocsShell } from "@/components/docs-shell"
import { DocsArticleLayout, type DocsTocItem } from "@/components/docs-article-layout"
import { CodeBlock, H2, P } from "@/components/docs-content"

const TOC: DocsTocItem[] = [
  { id: "install", label: "Install" },
  { id: "register", label: "Register an OAuth client" },
  { id: "configure", label: "Configure the client" },
  { id: "login-route", label: "Login route" },
  { id: "callback-route", label: "Callback route" },
  { id: "protect-routes", label: "Protect routes" },
  { id: "rbac", label: "Roles & permissions" },
  { id: "error-handling", label: "Error handling" },
  { id: "logout", label: "Logout" },
];

export default function ExpressDocsPage() {
  return (
    <DocsShell activeHref="/docs/express" defaultOpenSectionId="getting-started">
      <DocsArticleLayout badge="Getting started" title="Express" toc={TOC}>
        <P>
          Integrate AuthCore into an Express application using <code className="mono">@authcore/sdk</code>. The
          SDK drives the Authorization Code + PKCE flow, verifies tokens locally against AuthCore&apos;s JWKS, and
          can manage an encrypted, auto-refreshing session cookie for you.
        </P>

        <H2 id="install">Install</H2>
        <P>The SDK&apos;s Express integration lives at the <code className="mono">@authcore/sdk/middleware</code> subpath. It needs <code className="mono">express</code> as a peer dependency.</P>
        <CodeBlock code={"npm install @authcore/sdk express cookie-parser"} />

        <H2 id="register">Register an OAuth client</H2>
        <P>
          Before writing any code, register your application in the console as a <strong>Confidential</strong>{" "}
          client under <a href="/applications/new" style={{ color: "var(--accent)" }}>Applications → New</a>, with your
          callback URL (e.g. <code className="mono">http://localhost:4000/auth/callback</code>) added as a redirect
          URI. Note the Client ID and Client Secret shown on creation — the secret is shown only once.
        </P>

        <H2 id="configure">Configure the client</H2>
        <P>Create one <code className="mono">AuthCore</code> instance for the lifetime of your app — not one per request.</P>
        <CodeBlock code={`import { AuthCore } from "@authcore/sdk";

const authcore = new AuthCore({
  issuer: process.env.AUTHCORE_ISSUER,
  clientId: process.env.AUTHCORE_CLIENT_ID,
  clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
  redirectUri: "http://localhost:4000/auth/callback",
  // Only needed if you use the session-cookie helpers below — 32+ characters.
  sessionSecret: process.env.SESSION_SECRET,
});`} />
        <P>Every field also falls back to an environment variable if omitted: <code className="mono">AUTHCORE_ISSUER</code>, <code className="mono">AUTHCORE_CLIENT_ID</code>, <code className="mono">AUTHCORE_CLIENT_SECRET</code>, <code className="mono">AUTHCORE_REDIRECT_URI</code>, <code className="mono">AUTHCORE_SCOPE</code>, <code className="mono">AUTHCORE_SESSION_SECRET</code>.</P>

        <H2 id="login-route">Login route</H2>
        <P>Redirect the user to AuthCore, persisting the returned <code className="mono">state</code>, <code className="mono">nonce</code>, and <code className="mono">codeVerifier</code> so you can verify them on callback.</P>
        <CodeBlock code={`app.get("/auth/login", async (req, res) => {
  const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();

  // Persist these against the user's browser however your app already does sessions
  req.session.authcore = { state, nonce, codeVerifier };

  res.redirect(url);
});`} />

        <H2 id="callback-route">Callback route</H2>
        <P>Verify <code className="mono">state</code>, exchange the code for tokens, then start an AuthCore session cookie with <code className="mono">establishSession</code>.</P>
        <CodeBlock code={`import { establishSession } from "@authcore/sdk/middleware";

app.get("/auth/callback", async (req, res) => {
  const { state, nonce, codeVerifier } = req.session.authcore ?? {};

  if (!state || req.query.state !== state) {
    return res.status(403).send("State mismatch");
  }

  const tokens = await authcore.exchangeCodeForTokens({
    code: req.query.code,
    codeVerifier,
  });

  await establishSession(authcore, res, tokens);

  delete req.session.authcore;
  res.redirect("/dashboard");
});`} />

        <H2 id="protect-routes">Protect routes</H2>
        <P>
          <code className="mono">requireAuth</code> / <code className="mono">optionalAuth</code> are the only
          auth-checking middleware — there&apos;s no separate cookie-based vs. bearer-based family to pick between.
          Each request is checked, in order: an <code className="mono">Authorization: Bearer &lt;token&gt;</code>{" "}
          header, then a plain <code className="mono">authcore_access_token</code> cookie, then — only if neither
          is present — the encrypted <code className="mono">authcore_session</code> cookie set by{" "}
          <code className="mono">establishSession</code>, transparently refreshing (and re-setting the cookie) if
          the access token inside it is close to expiring. <code className="mono">req.authcore</code> holds the
          verified access-token claims either way; <code className="mono">req.authcoreSession</code> is only set
          when the match came from the session cookie.
        </P>
        <CodeBlock code={`import { requireAuth, optionalAuth } from "@authcore/sdk/middleware";

app.get("/dashboard", requireAuth(authcore), (req, res) => {
  res.render("dashboard", { user: req.authcore });
});

app.get("/", optionalAuth(authcore), (req, res) => {
  res.render("home", { loggedIn: !!req.authcore });
});

// Works identically for a bearer-token caller (mobile client, another service) — no separate
// middleware needed:
app.get("/api/protected", requireAuth(authcore), (req, res) => {
  res.json({ userId: req.authcore.sub, scope: req.authcore.scope });
});`} />
        <P>
          <strong>Testing tip:</strong> pasting a route&apos;s URL into a browser only exercises the session-cookie
          path, and only works after actually logging in (via <code className="mono">/auth/login</code> above) in
          that browser first. To test the bearer path, attach{" "}
          <code className="mono">Authorization: Bearer &lt;token&gt;</code> yourself with curl/Postman, using a
          token from <code className="mono">exchangeCodeForTokens</code>.
        </P>

        <H2 id="rbac">Roles & permissions</H2>
        <P>
          Beyond authentication, gate routes by what the signed-in user is actually allowed to do —{" "}
          <code className="mono">requireRole</code> and <code className="mono">requirePermission</code> check the
          token subject against the Roles, Permissions, and Groups you&apos;ve configured for this application in
          the console. Both run after <code className="mono">requireAuth</code>, which is what populates the token
          claims they read.
        </P>
        <CodeBlock code={`import { requireAuth, requireRole, requirePermission } from "@authcore/sdk/middleware";

// Passes if the user holds at least one of the listed roles
app.get("/admin", requireAuth(authcore), requireRole(authcore, "admin"), (req, res) => {
  res.render("admin");
});

// Passes only if the user holds every listed permission
app.delete(
  "/posts/:id",
  requireAuth(authcore),
  requirePermission(authcore, "posts:delete"),
  (req, res) => {
    // ...
  }
);`} />
        <P>
          Stacking both on the same route only calls AuthCore once — the resolved role/permission set is cached on{" "}
          <code className="mono">req.authcoreEffectiveAccess</code> for the lifetime of the request. This is a
          separate check from OAuth <code className="mono">scope</code> (what your client was granted at
          authorization time): <code className="mono">requireScope</code> checks the token&apos;s{" "}
          <code className="mono">scope</code> claim directly, with no extra request.
        </P>
        <CodeBlock code={`import { requireAuth, requireScope } from "@authcore/sdk/middleware";

app.get(
  "/api/reports",
  requireAuth(authcore),
  requireScope(authcore, "reports:read"),
  (req, res) => {
    // ...
  }
);`} />

        <H2 id="error-handling">Error handling</H2>
        <P>
          <code className="mono">requireAuth</code>, <code className="mono">requireScope</code>,{" "}
          <code className="mono">requireRole</code>, and <code className="mono">requirePermission</code> all reject
          via <code className="mono">next(err)</code> rather than sending a response themselves. Mount{" "}
          <code className="mono">authcoreErrorHandler()</code> after every route that uses this SDK&apos;s
          middleware to turn those errors into sensible status codes and a small JSON body automatically.
        </P>
        <CodeBlock code={`import { authcoreErrorHandler } from "@authcore/sdk/middleware";

// ...all your routes...

app.use(authcoreErrorHandler());`} />

        <H2 id="logout">Logout</H2>
        <CodeBlock code={`import { requireAuth, logout } from "@authcore/sdk/middleware";

app.post("/auth/logout", requireAuth(authcore), async (req, res) => {
  await logout(authcore, res, req.authcoreSession);
  res.redirect("/");
});`} />
        <P>
          <code className="mono">logout</code> revokes the session&apos;s tokens on AuthCore&apos;s side
          (RFC 7009) before clearing the cookie, so the refresh token can&apos;t be replayed after logout. If you
          only need to clear the local cookie without revoking anything server-side, call{" "}
          <code className="mono">destroySession(authcore, res)</code> directly instead.
        </P>
      </DocsArticleLayout>
    </DocsShell>
  );
}
