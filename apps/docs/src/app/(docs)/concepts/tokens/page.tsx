import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, H3, Table } from "@/components/content";

export const metadata: Metadata = { title: "Tokens" };

export default function Page() {
    return (
        <DocPage
            title="Tokens"
            lead="A successful sign-in gives your app three tokens. Each has one job: the access token proves a request is allowed, the ID token says who signed in, and the refresh token gets new ones."
        >
            <H2>At a glance</H2>
            <Table
                head={["Token", "Format", "Default lifetime", "Send it to"]}
                rows={[
                    ["Access token", "JWT, RS256", "15 minutes", "Your API, as a Bearer token"],
                    ["ID token", "JWT, RS256", "Same as the access token", "Nowhere. Your backend reads it once at sign-in"],
                    ["Refresh token", "Opaque string", "7 days", "Only AuthCore's /oauth/token (confidential clients only)"],
                ]}
            />
            <p>
                The defaults come from the server&apos;s <code>JWT_ACCESS_TOKEN_EXPIRY</code> and
                <code>JWT_REFRESH_TOKEN_EXPIRY</code>. Each application can override them in the console.
            </p>

            <H2>The token response</H2>
            <Code lang="json" title="POST /oauth/token → 200">{`{
  "access_token": "eyJhbGciOiJSUzI1NiIsImtpZCI6IjljMWUifQ…",
  "id_token": "eyJhbGciOiJSUzI1NiIsImtpZCI6IjljMWUifQ…",
  "refresh_token": "c2b4f0…",
  "token_type": "Bearer",
  "expires_in": 900,
  "scope": "openid profile email"
}`}</Code>
            <Callout kind="note" title="Public clients">
                AuthCore never returns a refresh token to a <code>PUBLIC</code> client, because it has no secret to
                protect one with. Public clients send the user through the sign-in flow again when the access token expires.
            </Callout>

            <H2>Access tokens</H2>
            <p>
                Your API accepts or rejects requests based on the access token. It&apos;s a JWT signed with your
                application&apos;s private key, so you can check it offline. The SDK&apos;s <code>verifyAccessToken</code>
                returns these claims:
            </p>
            <Table
                head={["Claim", "Meaning"]}
                rows={[
                    [<code key="1">sub</code>, "The user's ID. Use this as the foreign key in your own database."],
                    [<code key="2">clientId</code>, "Which client the token was issued to."],
                    [<code key="2a">aud</code>, "The audience: your client. Checked on verification."],
                    [<code key="2b">iss</code>, "The issuer: your AuthCore server URL. Checked on verification."],
                    [<code key="3">scope</code>, "Space-separated scopes the user consented to, e.g. openid profile email."],
                    [<code key="4">role</code>, "The user's platform role."],
                    [<code key="5">iat</code>, "Issued at (Unix seconds)."],
                    [<code key="6">exp</code>, "Expires at (Unix seconds). Expired tokens are rejected."],
                ]}
            />
            <Callout kind="note">
                Roles and permissions you define for your application aren&apos;t baked into the token. They&apos;re
                resolved when needed, so a change in the console takes effect immediately. See
                <a href="/guides/roles-permissions"> Roles &amp; permissions</a>.
            </Callout>

            <H2>ID tokens</H2>
            <p>
                The ID token is OpenID Connect&apos;s proof of who signed in. Verify it once, right after the code
                exchange: signature, <code>exp</code>, <code>iss</code> (must equal your issuer), <code>aud</code>
                (must equal your client ID) and the <code>nonce</code> you generated. Don&apos;t send it to APIs.
                Use the access token for that.
            </p>

            <H2>Refresh tokens</H2>
            <p>When the access token expires, trade the refresh token for a new set at <code>/oauth/token</code>:</p>
            <Code lang="http" title="POST /oauth/token">{`grant_type=refresh_token
&refresh_token=c2b4f0…
&client_id=northwind
&client_secret=…`}</Code>

            <H3>Rotation</H3>
            <p>
                With rotation on (the default), every refresh returns a <strong>new</strong> refresh token and
                retires the old one. Always store the newest one.
            </p>
            <H3>Reuse detection</H3>
            <p>
                If a retired refresh token is ever presented again, AuthCore assumes it was stolen and revokes the
                whole family of tokens descended from the original sign-in. The user has to sign in again.
            </p>
            <Callout kind="warning" title="Parallel requests">
                Two requests refreshing with the same token at the same moment look like reuse. The SDK prevents
                this by sharing one in-flight refresh per token (with a 10-second grace cache). If you call the
                token endpoint yourself, do the same.
            </Callout>

            <H2>Revoking tokens</H2>
            <p>
                On logout, revoke the refresh token at <code>/oauth/revoke</code> (RFC 7009). Clearing a cookie alone
                leaves the refresh token usable until it expires. The SDK&apos;s <code>logout()</code> revokes
                first, then clears the cookie.
            </p>
        </DocPage>
    );
}
