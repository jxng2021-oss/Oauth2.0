import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, H3, Step, Steps, Table } from "@/components/content";

export const metadata: Metadata = { title: "The sign-in flow" };

export default function Page() {
    return (
        <DocPage
            title="The sign-in flow"
            lead="Every AuthCore integration runs the OAuth 2.0 Authorization Code flow with PKCE. Here's who talks to whom, what's sent, and why each piece exists."
        >
            <H2>The actors</H2>
            <Table
                head={["Actor", "Role"]}
                rows={[
                    [<strong key="u">The user</strong>, "A person in a browser who wants to use your app."],
                    [<strong key="a">Your app</strong>, "The client. Its backend holds the client secret and talks to AuthCore's token endpoint."],
                    [<strong key="s">AuthCore</strong>, "The authorization server. It shows the hosted pages, checks the user, and issues codes and tokens."],
                ]}
            />

            <H2>Step by step</H2>
            <Steps>
                <Step title="Your app redirects to /oauth/authorize">
                    <p>
                        Your backend creates a random <code>code_verifier</code> and sends its SHA-256 hash as the
                        <code>code_challenge</code>. It also sends a random <code>state</code> (against CSRF) and a
                        <code>nonce</code> (against ID token replay). All are required.
                    </p>
                    <Code lang="http" title="GET /oauth/authorize">{`/oauth/authorize
  ?response_type=code
  &client_id=northwind
  &redirect_uri=https://northwind.app/auth/callback
  &scope=openid profile email
  &state=8f3c…
  &nonce=a91d…
  &code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
  &code_challenge_method=S256`}</Code>
                </Step>
                <Step title="AuthCore signs the user in">
                    <p>
                        The user signs in on AuthCore&apos;s hosted page with a password, passkey, or Google/GitHub. If the
                        application requires it, they also enter an authenticator code or use a passkey. If they&apos;re
                        already signed in to AuthCore, they just pick their account.
                    </p>
                </Step>
                <Step title="The user consents">
                    <p>
                        AuthCore shows which scopes your app is asking for. The consent is remembered: if the user has
                        already allowed every scope requested, this screen is skipped. Users can review and revoke
                        consents from their account.
                    </p>
                </Step>
                <Step title="AuthCore redirects back with a code">
                    <p>
                        The browser returns to your <code>redirect_uri</code> with <code>code</code> and the same
                        <code>state</code>. The code is single-use and expires after 10 minutes.
                    </p>
                    <Code lang="http">{`https://northwind.app/auth/callback?code=sp1x…&state=8f3c…`}</Code>
                </Step>
                <Step title="Your backend exchanges the code">
                    <p>
                        Your server checks that <code>state</code> matches, then calls the token endpoint with the code,
                        the original <code>code_verifier</code> and, for confidential apps, the client secret. AuthCore
                        hashes the verifier and compares it with the challenge from step 1.
                    </p>
                    <Code lang="http" title="POST /oauth/token">{`grant_type=authorization_code
&code=sp1x…
&client_id=northwind
&client_secret=…
&code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
&redirect_uri=https://northwind.app/auth/callback`}</Code>
                </Step>
                <Step title="Your app verifies and starts a session">
                    <p>
                        You get back an access token, an ID token and, for confidential clients, a refresh token. Verify the ID token&apos;s
                        signature, issuer, audience and <code>nonce</code>, then start your own session. The SDK does
                        all of this in <code>exchangeCodeForTokens</code>, <code>verifyIdToken</code> and
                        <code>establishSession</code>.
                    </p>
                </Step>
            </Steps>

            <H2>Why each piece exists</H2>
            <H3>PKCE</H3>
            <p>
                If someone intercepts the authorization code, it&apos;s useless without the <code>code_verifier</code>,
                which never left your backend. AuthCore only accepts <code>S256</code>. The weaker
                <code>plain</code> method is refused.
            </p>
            <H3>state</H3>
            <p>
                Ties the callback to the browser that started the flow, so an attacker can&apos;t trick a user into
                finishing a sign-in that the attacker started.
            </p>
            <H3>nonce</H3>
            <p>Embedded in the ID token. Checking it proves the token was minted for this sign-in, not replayed from another.</p>
            <H3>The back-channel exchange</H3>
            <p>
                Tokens are never put in the URL. Only the short-lived code travels through the browser, and turning
                it into tokens requires your backend.
            </p>

            <Callout kind="tip">
                After sign-in, your app verifies access tokens locally with AuthCore&apos;s public keys. It doesn&apos;t
                call AuthCore on every request. See <a href="/concepts/signing-keys">Signing keys &amp; JWKS</a>.
            </Callout>
        </DocPage>
    );
}
