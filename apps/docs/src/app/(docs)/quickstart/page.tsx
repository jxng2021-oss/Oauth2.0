import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Card, Cards, Code, H2, Step, Steps } from "@/components/content";

export const metadata: Metadata = { title: "Quickstart: Express" };

export default function Page() {
    return (
        <DocPage
            title="Quickstart: Express"
            lead="Add AuthCore sign-in, an encrypted session and protected routes to an Express app. You'll need an application registered in the console first."
        >
            <H2>Before you start</H2>
            <ul>
                <li>An AuthCore server you can reach (locally this is <code>http://localhost:4000</code>).</li>
                <li>
                    A <strong>confidential</strong> application in the console, with
                    <code>http://localhost:3000/auth/callback</code> as a redirect URI.
                    See <a href="/applications">Register an application</a>.
                </li>
                <li>Its <strong>Client ID</strong> and <strong>Client Secret</strong>.</li>
                <li>An Express app with <code>express-session</code> (or similar) to hold the PKCE values between the redirect and the callback.</li>
            </ul>

            <H2>Install</H2>
            <Code lang="bash">{`npm install @authcore/sdk`}</Code>
            <Callout kind="note">
                The SDK isn&apos;t on the public npm registry yet. Inside the AuthCore monorepo, add
                <code>&quot;@authcore/sdk&quot;: &quot;*&quot;</code> as a workspace dependency. Outside it, use
                <code>npm pack</code> or <code>npm link</code> from <code>packages/authcore-sdk</code>.
            </Callout>

            <H2>Configure</H2>
            <p>The SDK reads these environment variables, so <code>new AuthCore()</code> works with no arguments.</p>
            <Code lang="bash" title=".env">{`AUTHCORE_ISSUER=http://localhost:4000
AUTHCORE_CLIENT_ID=your-client-id
AUTHCORE_CLIENT_SECRET=your-client-secret
AUTHCORE_REDIRECT_URI=http://localhost:3000/auth/callback
# 32+ characters. Encrypts the session cookie (AES-256-GCM).
AUTHCORE_SESSION_SECRET=replace-with-a-long-random-string-of-32-chars`}</Code>

            <H2>Add sign-in</H2>
            <Steps>
                <Step title="Create the client">
                    <p>Create one instance and share it across your app. Endpoints and public keys are discovered automatically.</p>
                    <Code title="auth.ts">{`import { AuthCore } from "@authcore/sdk";

export const authcore = new AuthCore({
    issuer: process.env.AUTHCORE_ISSUER,
    clientId: process.env.AUTHCORE_CLIENT_ID,
    clientSecret: process.env.AUTHCORE_CLIENT_SECRET,
    redirectUri: process.env.AUTHCORE_REDIRECT_URI,
});`}</Code>
                </Step>
                <Step title="Send users to AuthCore">
                    <p>
                        <code>getAuthorizationUrl()</code> generates the PKCE verifier, <code>state</code> and <code>nonce</code>.
                        Keep them in the user&apos;s session: you need them again in the callback.
                    </p>
                    <Code title="routes/auth.ts">{`app.get("/auth/login", async (req, res) => {
    const { url, state, nonce, codeVerifier } = await authcore.getAuthorizationUrl();

    req.session.oauth = { state, nonce, codeVerifier };
    res.redirect(url);
});`}</Code>
                </Step>
                <Step title="Handle the callback">
                    <p>Check <code>state</code>, exchange the code for tokens, verify the ID token, then start a session.</p>
                    <Code title="routes/auth.ts">{`import { establishSession } from "@authcore/sdk/middleware";

app.get("/auth/callback", async (req, res) => {
    const { code, state } = req.query;
    const saved = req.session.oauth;

    if (!saved || saved.state !== state) {
        return res.status(403).send("Invalid state");
    }

    const tokens = await authcore.exchangeCodeForTokens({
        code: code as string,
        codeVerifier: saved.codeVerifier,
    });

    await authcore.verifyIdToken(tokens.idToken!, { nonce: saved.nonce });
    await establishSession(authcore, res, tokens); // encrypted, httpOnly cookie

    delete req.session.oauth;
    res.redirect("/dashboard");
});`}</Code>
                </Step>
                <Step title="Protect routes">
                    <p>
                        <code>requireAuth</code> accepts a bearer token or the session cookie, and refreshes expired sessions
                        on its own. <code>req.authcore</code> holds the verified claims.
                    </p>
                    <Code title="routes/app.ts">{`import { requireAuth, logout, authcoreErrorHandler } from "@authcore/sdk/middleware";

app.get("/dashboard", requireAuth(authcore), (req, res) => {
    res.json({ userId: req.authcore!.sub, scope: req.authcore!.scope });
});

app.post("/auth/logout", requireAuth(authcore), async (req, res) => {
    await logout(authcore, res, req.authcoreSession); // revokes tokens, clears cookie
    res.redirect("/");
});

// After all routes: turns SDK errors into 401 / 403 JSON responses.
app.use(authcoreErrorHandler());`}</Code>
                </Step>
            </Steps>

            <H2>Try it</H2>
            <p>
                Start your app and open <code>http://localhost:3000/auth/login</code>. You&apos;ll land on AuthCore&apos;s
                hosted sign-in page, and after signing in you&apos;ll be back on <code>/dashboard</code> with a session.
            </p>
            <Callout kind="tip" title="Testing with curl">
                Browsers use the session cookie. Scripts can send <code>Authorization: Bearer &lt;access token&gt;</code>
                instead, and the same <code>requireAuth</code> accepts it.
            </Callout>

            <H2>Next steps</H2>
            <Cards>
                <Card href="/sdk/middleware" title="Express middleware">Scope, permission and role guards.</Card>
                <Card href="/sdk/sessions" title="Sessions">How the cookie refreshes, and logging out properly.</Card>
                <Card href="/concepts/sign-in-flow" title="The sign-in flow">What just happened, step by step.</Card>
            </Cards>
        </DocPage>
    );
}
