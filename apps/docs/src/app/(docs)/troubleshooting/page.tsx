import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, H2, Table } from "@/components/content";

export const metadata: Metadata = { title: "Troubleshooting" };

export default function Page() {
    return (
        <DocPage
            title="Troubleshooting"
            lead="The errors people hit most often while integrating, what they mean, and the fix."
        >
            <H2>During sign-in</H2>
            <Table
                head={["Symptom", "Likely cause and fix"]}
                rows={[
                    ["AuthCore shows an error page instead of the sign-in form", <>The <code>redirect_uri</code> doesn&apos;t exactly match a registered one: check trailing slashes, ports and http vs https. Or the <code>client_id</code> is wrong or the client is disabled.</>],
                    [<code key="1">invalid_request: Missing required authorization parameters</code>, <>Every <code>/oauth/authorize</code> parameter is required, including <code>state</code>, <code>nonce</code> and the PKCE challenge. Use <code>getAuthorizationUrl()</code> to build it.</>],
                    [<code key="2">invalid_scope</code>, "You asked for a scope the server doesn't support, or this client isn't allowed. Check the client's allowed scopes in the console."],
                    ["Callback says Invalid state", <>The PKCE values weren&apos;t kept between the redirect and the callback. Make sure your session middleware runs on both routes and the session cookie survives the round trip (check <code>SameSite</code> and domain).</>],
                    ["Google or GitHub button fails", "The provider credentials aren't set for this application in the console, or the provider's callback URL doesn't match."],
                ]}
            />

            <H2>Exchanging the code</H2>
            <Table
                head={["Symptom", "Likely cause and fix"]}
                rows={[
                    [<code key="1">TokenExchangeError: invalid_grant</code>, <>The code was already used, is older than 10 minutes, or the <code>code_verifier</code> / <code>redirect_uri</code> differ from the authorize request.</>],
                    [<code key="2">invalid_client</code>, "Wrong client secret, or a confidential client sent no secret. Rotate the secret in the console if you've lost it."],
                    [<code key="3">InvalidTokenError</code>, <> on <code>verifyIdToken</code>: the <code>nonce</code> doesn&apos;t match the one you stored, or <code>issuer</code> in your SDK config differs from the server&apos;s <code>AUTH_SERVER_URL</code>.</>],
                ]}
            />

            <H2>On protected routes</H2>
            <Table
                head={["Symptom", "Likely cause and fix"]}
                rows={[
                    ["401 in the browser right after signing in", <><code>establishSession()</code> wasn&apos;t called, or <code>sessionSecret</code> changed. Also check the cookie is actually being set on your domain.</>],
                    ["401 from curl / Postman", <>You&apos;re on the bearer path: send <code>Authorization: Bearer &lt;access token&gt;</code>. Browser cookies don&apos;t apply there.</>],
                    [<code key="1">JWKSDownloadError</code>, <>The SDK can&apos;t reach <code>{"{issuer}"}</code>/discovery or the JWKS, or no key matches the token&apos;s <code>kid</code>. Check the issuer URL and network access from your server.</>],
                    ["403 insufficient_scope", "The user is signed in but lacks the scope, permission or role the route requires. Check their roles in the console."],
                    ["Users randomly signed out under load", <>Refresh-token reuse detection. Two processes refreshed the same token. Run one instance or use sticky sessions, and never refresh with an old token.</>],
                ]}
            />

            <H2>Configuration</H2>
            <Table
                head={["Symptom", "Likely cause and fix"]}
                rows={[
                    [<code key="1">ConfigurationError</code>, <>A required option is missing (<code>issuer</code>, <code>clientId</code>), or <code>sessionSecret</code> is shorter than 32 characters.</>],
                    [<code key="2">DiscoveryError</code>, <>The issuer URL is wrong or unreachable. Opening <code>{"{issuer}"}/.well-known/openid-configuration</code> in a browser should return JSON.</>],
                    ["Passkey sign-in fails with a SecurityError", <>The page&apos;s origin doesn&apos;t satisfy the server&apos;s <code>PASSKEY_RP_ID</code>. Passkeys also need HTTPS or <code>localhost</code>.</>],
                    ["Verification or reset emails never arrive", <>SMTP isn&apos;t configured on the server. In local development, set <code>EMAIL_MODE=console</code> to print emails to the server log instead.</>],
                    [<code key="3">429 Too Many Requests</code>, "You hit a rate limit. Wait and retry, and avoid tight retry loops in scripts."],
                ]}
            />

            <Callout kind="tip">
                Still stuck? The console&apos;s audit log for your application records each sign-in, token and
                consent event, which usually shows exactly where a flow stopped.
            </Callout>
        </DocPage>
    );
}
