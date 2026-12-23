import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, H3, Table } from "@/components/content";

export const metadata: Metadata = { title: "AuthCore client" };

export default function Page() {
    return (
        <DocPage
            title="AuthCore client"
            lead="The AuthCore class is the core of @authcore/sdk. Create it once and share it. It discovers endpoints, caches keys, and runs every protocol call."
        >
            <H2>Import paths</H2>
            <Table
                head={["Path", "Contains", "Needs Express?"]}
                rows={[
                    [<code key="1">@authcore/sdk</code>, "AuthCore class, errors, verifyWebhookSignature, types", "No"],
                    [<code key="2">@authcore/sdk/middleware</code>, "Express middleware: auth, guards, sessions, logout, webhooks, error handler", "Yes (peer dependency)"],
                    [<code key="3">@authcore/sdk/passport</code>, "AuthCoreStrategy for Passport", "No"],
                ]}
            />

            <H2>Constructor</H2>
            <Code>{`import { AuthCore } from "@authcore/sdk";

const authcore = new AuthCore({
    issuer: process.env.AUTHCORE_ISSUER,
    clientId: process.env.AUTHCORE_CLIENT_ID,
    clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
    redirectUri: process.env.AUTHCORE_REDIRECT_URI,
});`}</Code>
            <Table
                head={["Option", "Required", "Env fallback", "Default"]}
                rows={[
                    [<code key="a">issuer</code>, "Yes", <code key="a2">AUTHCORE_ISSUER</code>, "-"],
                    [<code key="b">clientId</code>, "Yes", <code key="b2">AUTHCORE_CLIENT_ID</code>, "-"],
                    [<code key="c">clientSecret</code>, "Confidential apps", <code key="c2">AUTHCORE_CLIENT_SECRET</code>, "-"],
                    [<code key="d">redirectUri</code>, "For the redirect flow", <code key="d2">AUTHCORE_REDIRECT_URI</code>, "-"],
                    [<code key="e">scope</code>, "No", <code key="e2">AUTHCORE_SCOPE</code>, <code key="e3">&quot;openid profile email&quot;</code>],
                    [<code key="f">sessionSecret</code>, "For session helpers", <code key="f2">AUTHCORE_SESSION_SECRET</code>, "- (min 32 chars)"],
                    [<code key="g">sessionCookieName</code>, "No", "-", <code key="g3">&quot;authcore_session&quot;</code>],
                    [<code key="h">sessionMaxAgeSeconds</code>, "No", "-", "604800 (7 days)"],
                    [<code key="i">sessionRefreshSkewSeconds</code>, "No", "-", "30"],
                    [<code key="j">jwksCacheMaxAgeMs</code>, "No", "-", "3600000 (1 hour)"],
                    [<code key="k">fetch</code>, "No", "-", "global fetch"],
                ]}
            />

            <H2>Sign-in flow</H2>
            <H3>getAuthorizationUrl(options?)</H3>
            <p>
                Builds the <code>/oauth/authorize</code> URL. Generates the PKCE pair, <code>state</code> and <code>nonce</code>
                unless you pass your own. Store the returned values for the callback.
            </p>
            <Code>{`const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();`}</Code>

            <H3>{"exchangeCodeForTokens({ code, codeVerifier, redirectUri? })"}</H3>
            <p>Swaps the authorization code for a token set. Throws <code>TokenExchangeError</code> if AuthCore rejects it.</p>
            <Code>{`const tokens = await authcore.exchangeCodeForTokens({ code, codeVerifier });
// { accessToken, idToken, refreshToken, expiresIn, ... }`}</Code>

            <H3>refreshTokens(refreshToken)</H3>
            <p>
                Gets a new token set. Concurrent calls with the same token share one request (10-second grace cache),
                so parallel requests don&apos;t trip <a href="/concepts/tokens#reuse-detection">reuse detection</a>.
            </p>

            <H2>Verifying tokens</H2>
            <H3>verifyAccessToken(token)</H3>
            <p>Checks the RS256 signature against your JWKS, the expiry, the issuer and the audience. Returns the claims.</p>
            <Code>{`const claims = await authcore.verifyAccessToken(token);
// { sub, clientId, aud, iss, scope, role, iat, exp }`}</Code>

            <H3>{"verifyIdToken(token, { nonce? })"}</H3>
            <p>Checks signature, <code>exp</code>, <code>iss</code>, <code>aud</code> (your client ID) and, if given, <code>nonce</code>.</p>

            <H2>User data</H2>
            <H3>getUserInfo(accessToken)</H3>
            <p>Calls <code>/oauth/userinfo</code> and returns the user&apos;s profile for the granted scopes.</p>
            <H3>getEffectiveAccess(accessToken)</H3>
            <p>
                Returns <code>{"{ roles, permissions }"}</code> for the user, as configured for your application. You
                usually want the <a href="/guides/roles-permissions">requireRole / requirePermission</a> middleware instead.
            </p>

            <H2>Sessions & revocation</H2>
            <Table
                head={["Method", "What it does"]}
                rows={[
                    [<code key="1">createSession(tokens)</code>, "Encrypts a token set into a cookie value."],
                    [<code key="2">readSession(cookie)</code>, "Decrypts a cookie value. Returns null if it's invalid or tampered with. No refresh."],
                    [<code key="3">getValidSession(cookie)</code>, "Decrypts and refreshes if expired. Returns { payload, refreshed, cookieValue } or null."],
                    [<code key="4">revokeSession(session)</code>, "Revokes the refresh token (or access token) server-side, per RFC 7009."],
                    [<code key="5">getSessionCookieName()</code>, "The configured cookie name."],
                    [<code key="6">getDiscoveryDocument()</code>, "The cached OpenID discovery document."],
                ]}
            />
            <Callout kind="tip">
                In Express you rarely call these directly. <a href="/sdk/sessions">The session middleware</a> wraps them.
            </Callout>
        </DocPage>
    );
}
