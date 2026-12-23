import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, H3, Table } from "@/components/content";

export const metadata: Metadata = { title: "Signing keys & JWKS" };

export default function Page() {
    return (
        <DocPage
            title="Signing keys & JWKS"
            lead="Each application's tokens are signed with its own RSA key. Your app verifies them with the matching public key, published at a JWKS URL."
        >
            <H2>One key pair per client</H2>
            <p>
                Many identity providers sign every token with one global key. AuthCore gives every OAuth client its
                own RSA-2048 key pair, created the first time it&apos;s needed. A token minted for one app can&apos;t
                pass verification in another, even on the same AuthCore server.
            </p>
            <p>Private keys are encrypted at rest with AES-256-GCM and never leave the server.</p>

            <H2>Finding the public keys</H2>
            <p>
                Because keys are per client, the JWKS URL is too. Ask the discovery document for it by passing your
                <code>client_id</code>:
            </p>
            <Code lang="bash">{`curl "http://localhost:4000/.well-known/openid-configuration?client_id=northwind"`}</Code>
            <Code lang="json" title="Response (excerpt)">{`{
  "issuer": "http://localhost:4000",
  "authorization_endpoint": "http://localhost:4000/oauth/authorize",
  "token_endpoint": "http://localhost:4000/oauth/token",
  "jwks_uri": "http://localhost:4000/clients/<client-row-id>/keys/.well-known/jwks.json",
  "id_token_signing_alg_values_supported": ["RS256"],
  "code_challenge_methods_supported": ["S256"]
}`}</Code>
            <Callout kind="note">
                Without <code>client_id</code>, the discovery document leaves <code>jwks_uri</code> out. The SDK always
                sends it, so you don&apos;t need to build this URL yourself.
            </Callout>

            <H2>How verification works</H2>
            <ol>
                <li>Read the <code>kid</code> (key ID) from the token&apos;s header.</li>
                <li>Find the key with that <code>kid</code> in the JWKS. The SDK caches the set for an hour by default (<code>jwksCacheMaxAgeMs</code>).</li>
                <li>If the <code>kid</code> isn&apos;t in the cached set, re-fetch the JWKS once. A new key has probably just rotated in.</li>
                <li>Verify the RS256 signature, then the claims (<code>exp</code>, and for ID tokens <code>iss</code>, <code>aud</code> and <code>nonce</code>).</li>
            </ol>

            <H2>Rotation</H2>
            <Table
                head={["Phase", "Duration", "Signs new tokens?", "Verifies tokens?"]}
                rows={[
                    ["Active", "10 days", "Yes", "Yes"],
                    ["Deprecated", "10 days", "No", "Yes"],
                    ["Expired", "-", "No", "No"],
                ]}
            />
            <p>
                The deprecated phase means tokens signed just before a rotation keep verifying until they expire
                naturally. No user is signed out by a key change.
            </p>
            <H3>Rotating manually</H3>
            <p>
                If you suspect a key is compromised, rotate it from the application&apos;s signing-keys page in the
                console. The new key starts signing straight away, and the SDK finds it through the unknown-<code>kid</code>
                re-fetch.
            </p>
        </DocPage>
    );
}
