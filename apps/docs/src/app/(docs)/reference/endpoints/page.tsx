import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, H3, Table } from "@/components/content";

export const metadata: Metadata = { title: "OAuth endpoints" };

export default function Page() {
    return (
        <DocPage
            title="OAuth endpoints"
            lead="The public OAuth 2.0 / OpenID Connect surface of an AuthCore server. Paths are relative to your issuer, e.g. http://localhost:4000."
        >
            <H2>Summary</H2>
            <Table
                head={["Method", "Path", "Purpose"]}
                rows={[
                    ["GET", <code key="1">/.well-known/openid-configuration</code>, "Discovery document"],
                    ["GET", <code key="2">/clients/:id/keys/.well-known/jwks.json</code>, "Public signing keys for one client"],
                    ["GET", <code key="3">/oauth/authorize</code>, "Start a sign-in"],
                    ["POST", <code key="4">/oauth/token</code>, "Exchange a code or refresh token"],
                    ["GET", <code key="5">/oauth/userinfo</code>, "The signed-in user's profile"],
                    ["GET", <code key="6">/oauth/effective-access</code>, "The user's roles and permissions"],
                    ["POST", <code key="7">/oauth/revoke</code>, "Revoke a token (RFC 7009)"],
                ]}
            />

            <H2>Discovery</H2>
            <Code lang="http">{`GET /.well-known/openid-configuration?client_id=<client_id>`}</Code>
            <p>
                Returns the endpoints and capabilities below. Pass <code>client_id</code> to get your
                <code>jwks_uri</code>. Keys are per client, so it&apos;s omitted otherwise.
            </p>
            <Table
                head={["Field", "Value"]}
                rows={[
                    [<code key="1">response_types_supported</code>, <code key="1v">[&quot;code&quot;]</code>],
                    [<code key="2">grant_types_supported</code>, <code key="2v">[&quot;authorization_code&quot;, &quot;refresh_token&quot;]</code>],
                    [<code key="3">code_challenge_methods_supported</code>, <code key="3v">[&quot;S256&quot;]</code>],
                    [<code key="4">id_token_signing_alg_values_supported</code>, <code key="4v">[&quot;RS256&quot;]</code>],
                    [<code key="5">token_endpoint_auth_methods_supported</code>, <code key="5v">[&quot;client_secret_post&quot;, &quot;none&quot;]</code>],
                    [<code key="6">scopes_supported</code>, "openid, profile, email, phone, address, offline_access, read, write"],
                ]}
            />

            <H2>Authorize</H2>
            <Code lang="http">{`GET /oauth/authorize`}</Code>
            <p>Redirect the browser here. All parameters are required.</p>
            <Table
                head={["Parameter", "Value"]}
                rows={[
                    [<code key="1">response_type</code>, <code key="1v">code</code>],
                    [<code key="2">client_id</code>, "Your client ID"],
                    [<code key="3">redirect_uri</code>, "One of your registered redirect URIs, exactly"],
                    [<code key="4">scope</code>, "Space-separated, e.g. openid profile email"],
                    [<code key="5">state</code>, "Random value, echoed back to your callback"],
                    [<code key="6">nonce</code>, "Random value, embedded in the ID token"],
                    [<code key="7">code_challenge</code>, "BASE64URL(SHA256(code_verifier))"],
                    [<code key="8">code_challenge_method</code>, <code key="8v">S256</code>],
                ]}
            />
            <p>
                On success the browser returns to <code>redirect_uri?code=…&amp;state=…</code>. The code is single-use and
                expires after 10 minutes.
            </p>

            <H2>Token</H2>
            <Code lang="http">{`POST /oauth/token
Content-Type: application/x-www-form-urlencoded`}</Code>
            <H3>Authorization code grant</H3>
            <Table
                head={["Field", "Notes"]}
                rows={[
                    [<code key="1">grant_type</code>, <code key="1v">authorization_code</code>],
                    [<code key="2">code</code>, "From the callback"],
                    [<code key="3">code_verifier</code>, "The original PKCE verifier"],
                    [<code key="4">redirect_uri</code>, "Same value as in /authorize"],
                    [<code key="5">client_id</code>, "Your client ID"],
                    [<code key="6">client_secret</code>, "Confidential clients only"],
                ]}
            />
            <H3>Refresh token grant</H3>
            <Table
                head={["Field", "Notes"]}
                rows={[
                    [<code key="1">grant_type</code>, <code key="1v">refresh_token</code>],
                    [<code key="2">refresh_token</code>, "The newest refresh token you hold"],
                    [<code key="3">client_id</code>, "Your client ID"],
                    [<code key="4">client_secret</code>, "Confidential clients only"],
                ]}
            />
            <Code lang="json" title="200 OK">{`{
  "access_token": "eyJ…",
  "id_token": "eyJ…",
  "refresh_token": "c2b4…",
  "token_type": "Bearer",
  "expires_in": 900,
  "scope": "openid profile email"
}`}</Code>
            <p>Public clients never receive a <code>refresh_token</code>.</p>

            <H2>UserInfo</H2>
            <Code lang="http">{`GET /oauth/userinfo
Authorization: Bearer <access_token>`}</Code>
            <p>Returns the user&apos;s profile claims for the scopes they granted.</p>

            <H2>Effective access</H2>
            <Code lang="http">{`GET /oauth/effective-access
Authorization: Bearer <access_token>

200 OK
{ "roles": ["editor"], "permissions": ["billing.refund"] }`}</Code>

            <H2>Revoke</H2>
            <Code lang="http">{`POST /oauth/revoke
Authorization: Bearer <access_token>
Content-Type: application/x-www-form-urlencoded

token=<refresh_or_access_token>`}</Code>
            <p>Revoking a refresh token also invalidates every token descended from it.</p>

            <H2>Rate limits</H2>
            <p>
                Endpoints are rate-limited per IP address. The token endpoint uses the stricter authentication tier.
                Over the limit, you get <code>429 Too Many Requests</code>. Back off and retry.
            </p>
            <Callout kind="note">
                Errors come back as JSON with a machine-readable code and a readable message:
                <code>{"{ \"error\": \"invalid_request\", \"message\": \"…\" }"}</code>.
            </Callout>
        </DocPage>
    );
}
