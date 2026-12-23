import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, Table } from "@/components/content";

export const metadata: Metadata = { title: "Sessions" };

export default function Page() {
    return (
        <DocPage
            title="Sessions"
            lead="The SDK can keep a signed-in user's tokens in an encrypted cookie, refresh them silently, and revoke them on logout. Your code never handles a raw token."
        >
            <H2>How the session cookie works</H2>
            <ul>
                <li>The whole token set is encrypted with AES-256-GCM using your <code>sessionSecret</code>, so the browser can&apos;t read or change it.</li>
                <li>The cookie is <code>httpOnly</code>, so page scripts can&apos;t read it either.</li>
                <li>It&apos;s called <code>authcore_session</code> by default and lasts 7 days (<code>sessionMaxAgeSeconds</code>).</li>
            </ul>
            <Callout kind="warning">
                <code>sessionSecret</code> (or <code>AUTHCORE_SESSION_SECRET</code>) must be at least 32 characters, or the
                session helpers throw a <code>ConfigurationError</code>. Changing it signs everyone out.
            </Callout>

            <H2>Starting a session</H2>
            <p>Call <code>establishSession</code> once, right after the code exchange:</p>
            <Code>{`import { establishSession } from "@authcore/sdk/middleware";

const tokens = await authcore.exchangeCodeForTokens({ code, codeVerifier });
await authcore.verifyIdToken(tokens.idToken!, { nonce });
await establishSession(authcore, res, tokens);`}</Code>

            <H2>Silent refresh</H2>
            <p>
                When <code>requireAuth</code> or <code>optionalAuth</code> reads the cookie and the access token has
                expired, or will expire within <code>sessionRefreshSkewSeconds</code> (30 by default), it refreshes the
                tokens and re-issues the cookie on the same response. The route never sees an expired token.
            </p>
            <p>
                If several requests hit an expired session at the same moment, they share one refresh, so
                refresh-token <a href="/concepts/tokens#reuse-detection">reuse detection</a> isn&apos;t triggered.
            </p>
            <Callout kind="note">
                Refresh sharing happens inside one Node process. If you run several instances behind a load balancer,
                sticky sessions keep one user&apos;s requests on one instance.
            </Callout>

            <H2>Logging out</H2>
            <Code>{`import { requireAuth, logout } from "@authcore/sdk/middleware";

app.post("/auth/logout", requireAuth(authcore), async (req, res) => {
    await logout(authcore, res, req.authcoreSession);
    res.redirect("/");
});`}</Code>
            <Table
                head={["Function", "Revokes tokens at AuthCore", "Clears the cookie"]}
                rows={[
                    [<code key="1">logout(authcore, res, session)</code>, "Yes", "Yes"],
                    [<code key="2">destroySession(authcore, res)</code>, "No", "Yes"],
                ]}
            />
            <p>
                Use <code>logout</code>. <code>destroySession</code> only forgets the session locally, so the refresh
                token stays usable until it expires. If revocation fails (for example, the token was already
                revoked), <code>logout</code> logs the error and still clears the cookie, so the user is always
                signed out locally.
            </p>

            <H2>Without Express</H2>
            <p>The same building blocks exist on the client itself:</p>
            <Code>{`const cookie = await authcore.createSession(tokens);          // encrypt
const result = await authcore.getValidSession(cookieValue);   // decrypt + refresh
if (result?.refreshed) setCookie(result.cookieValue);         // write back
await authcore.revokeSession(result!.payload);                // on logout`}</Code>
        </DocPage>
    );
}
