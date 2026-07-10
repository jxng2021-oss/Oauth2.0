"use client"

import { DocsShell } from "@/components/docs-shell"
import { DocsArticleLayout, type DocsTocItem } from "@/components/docs-article-layout"
import { H2, P, Ol } from "@/components/docs-content"

const TOC: DocsTocItem[] = [
  { id: "overview", label: "Overview" },
  { id: "actors", label: "The actors" },
  { id: "step-by-step", label: "Step by step" },
  { id: "pkce", label: "PKCE, explained" },
  { id: "tokens", label: "Token types" },
];

export default function HowItWorksDocsPage() {
  return (
    <DocsShell activeHref="/docs/how-it-works" defaultOpenSectionId="how-it-works">
      <DocsArticleLayout badge="Concepts" title="How AuthCore works" toc={TOC}>
        <H2 id="overview">Overview</H2>
        <P>
          AuthCore is an OAuth 2.0 / OpenID Connect identity provider. Every integration — the{" "}
          <a href="/docs/express" style={{ color: "var(--accent)" }}>Express SDK</a> included — goes through the same
          protocol underneath: the <strong>Authorization Code flow with PKCE</strong>. PKCE is mandatory and{" "}
          <code className="mono">S256</code>-only across the whole platform; there is no way to skip it, even for a{" "}
          confidential client with a client secret.
        </P>

        <H2 id="actors">The actors</H2>
        <P>Four parties are involved in every login:</P>
        <Ol>
          <li><strong>The user&apos;s browser</strong> — where the redirects actually happen.</li>
          <li><strong>Your application</strong> (the OAuth &ldquo;client&rdquo;) — registered in this console, holding a Client ID and, if confidential, a Client Secret.</li>
          <li><strong>AuthCore&apos;s hosted login/consent screens</strong> — where the user authenticates and approves the scopes your app is requesting.</li>
          <li><strong>AuthCore&apos;s backend</strong> — validates every step and is the only party that ever issues a code or a token.</li>
        </Ol>

        <H2 id="step-by-step">Step by step</H2>
        <Ol>
          <li>
            Your app generates a random <code className="mono">code_verifier</code>, derives a{" "}
            <code className="mono">code_challenge</code> from it, and redirects the browser to{" "}
            <code className="mono">GET /oauth/authorize</code> with <code className="mono">client_id</code>,{" "}
            <code className="mono">redirect_uri</code>, <code className="mono">response_type=code</code>,{" "}
            <code className="mono">scope</code>, <code className="mono">state</code>,{" "}
            <code className="mono">code_challenge</code>, <code className="mono">code_challenge_method=S256</code>,
            and <code className="mono">nonce</code>.
          </li>
          <li>
            AuthCore validates the request (client exists and is active, the redirect URI is one you registered,
            scopes are supported), then shows its own hosted login screen — or, if this browser already has a
            recognized AuthCore session, an account picker instead.
          </li>
          <li>
            After the user authenticates, if this is the first time they&apos;re approving your app for these
            scopes, AuthCore shows a consent screen. Once approved (or on a repeat login where consent already
            covers everything requested), AuthCore mints a single-use authorization code and redirects the browser
            back to your <code className="mono">redirect_uri</code> with <code className="mono">?code=&amp;state=</code>.
          </li>
          <li>
            Your backend checks that the returned <code className="mono">state</code> matches what it generated in
            step 1, then exchanges the code server-to-server via{" "}
            <code className="mono">POST /oauth/token</code>, sending the code, your{" "}
            <code className="mono">client_id</code> / <code className="mono">client_secret</code>, and the original{" "}
            <code className="mono">code_verifier</code>.
          </li>
          <li>
            AuthCore verifies the code is unused and unexpired, was issued to this exact client and redirect URI,
            and that <code className="mono">SHA-256(code_verifier)</code> matches the{" "}
            <code className="mono">code_challenge</code> from step 1 — then returns an{" "}
            <code className="mono">access_token</code>, <code className="mono">id_token</code>, and{" "}
            <code className="mono">refresh_token</code>.
          </li>
        </Ol>

        <H2 id="pkce">PKCE, explained</H2>
        <P>
          PKCE (Proof Key for Code Exchange) binds the authorization code to whoever originally requested it. Your
          app generates a random <code className="mono">code_verifier</code>, sends only its SHA-256 hash (the{" "}
          <code className="mono">code_challenge</code>) at step 1, and reveals the actual{" "}
          <code className="mono">code_verifier</code> only at the final code-exchange step. Even if the authorization
          code were somehow intercepted in between, it&apos;s useless without the verifier — which never travels
          through the browser at all.
        </P>

        <H2 id="tokens">Token types</H2>
        <Ol>
          <li>
            <strong>Access token</strong> — an RS256-signed JWT, short-lived (15 minutes by default). Verify it
            locally against your client&apos;s JWKS endpoint rather than calling back to AuthCore on every request.
          </li>
          <li>
            <strong>ID token</strong> — an RS256-signed JWT carrying the user&apos;s profile claims, returned only
            if you requested the <code className="mono">openid</code> scope. It echoes back the{" "}
            <code className="mono">nonce</code> you sent in step 1, so verify that too.
          </li>
          <li>
            <strong>Refresh token</strong> — an opaque, longer-lived token. It rotates every time it&apos;s used —
            presenting an already-used one is treated as token theft and revokes every token in that refresh chain.
          </li>
        </Ol>
      </DocsArticleLayout>
    </DocsShell>
  );
}
