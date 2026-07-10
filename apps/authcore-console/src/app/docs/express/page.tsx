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
          client under <a href="/clients/new" style={{ color: "var(--accent)" }}>Applications → New</a>, with your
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
          Use <code className="mono">requireSession</code> / <code className="mono">optionalSession</code> for the
          cookie-based flow above — both transparently refresh the access token and re-set the cookie when it&apos;s
          close to expiring. <code className="mono">req.authcore</code> holds the verified access-token claims;
          <code className="mono"> req.authcoreSession</code> holds the full session payload.
        </P>
        <CodeBlock code={`import { requireSession, optionalSession } from "@authcore/sdk/middleware";

app.get("/dashboard", requireSession(authcore), (req, res) => {
  res.render("dashboard", { user: req.authcore });
});

app.get("/", optionalSession(authcore), (req, res) => {
  res.render("home", { loggedIn: !!req.authcore });
});`} />
        <P>
          If your app instead accepts bearer tokens directly (e.g. a mobile client sending{" "}
          <code className="mono">Authorization: Bearer &lt;token&gt;</code>), use{" "}
          <code className="mono">requireAuth</code> / <code className="mono">optionalAuth</code> instead — these
          verify the token but never auto-refresh it. Don&apos;t mix the two families on the same route.
        </P>
        <CodeBlock code={`import { requireAuth } from "@authcore/sdk/middleware";

app.get("/api/protected", requireAuth(authcore), (req, res) => {
  res.json({ userId: req.authcore.sub, scope: req.authcore.scope });
});`} />

        <H2 id="logout">Logout</H2>
        <CodeBlock code={`import { destroySession } from "@authcore/sdk/middleware";

app.post("/auth/logout", (req, res) => {
  destroySession(authcore, res);
  res.redirect("/");
});`} />
        <P>
          This only clears the local cookie. To also revoke the refresh token on AuthCore&apos;s side, call{" "}
          <code className="mono">POST /oauth/revoke</code> yourself before redirecting.
        </P>
      </DocsArticleLayout>
    </DocsShell>
  );
}
