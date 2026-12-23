import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Code, H2, Table } from "@/components/content";

export const metadata: Metadata = { title: "Errors" };

export default function Page() {
    return (
        <DocPage
            title="Errors"
            lead="Every error the SDK throws extends AuthCoreError and carries a stable code you can branch on."
        >
            <H2>Error classes</H2>
            <Table
                head={["Class", "code", "HTTP", "Thrown when"]}
                rows={[
                    [<code key="1">ConfigurationError</code>, <code key="1c">configuration_error</code>, "500", "Config is missing or invalid, including a short sessionSecret."],
                    [<code key="2">DiscoveryError</code>, <code key="2c">discovery_error</code>, "502", "The discovery document couldn't be fetched or was malformed."],
                    [<code key="3">JWKSDownloadError</code>, <code key="3c">jwks_download_error</code>, "502", "The JWKS was unreachable, or no key matched the token's kid."],
                    [<code key="4">InvalidTokenError</code>, <code key="4c">invalid_token</code>, "401", "Signature, expiry, issuer, audience or nonce check failed."],
                    [<code key="5">TokenExchangeError</code>, <code key="5c">token_exchange_error</code>, "its status, or 502", "The token or revocation endpoint returned an error. Has status and responseBody."],
                    [<code key="6">UnauthorizedError</code>, <code key="6c">unauthorized</code>, "401", "No valid bearer token or session."],
                    [<code key="7">InsufficientScopeError</code>, <code key="7c">insufficient_scope</code>, "403", "Signed in, but missing a required scope, permission or role."],
                    [<code key="8">WebhookVerificationError</code>, <code key="8c">invalid_webhook_signature</code>, "400", "A webhook signature was missing or didn't match."],
                ]}
            />

            <H2>Handling them in Express</H2>
            <p>
                <code>authcoreErrorHandler()</code> catches any <code>AuthCoreError</code> and responds with the status
                above and a JSON body. Errors that aren&apos;t from the SDK go on to your own handler.
            </p>
            <Code>{`import { authcoreErrorHandler } from "@authcore/sdk/middleware";

app.use(authcoreErrorHandler());
app.use((err, req, res, next) => {
    // your own errors
});`}</Code>
            <Code lang="json" title="Response body">{`{ "error": "insufficient_scope", "message": "Missing permission(s): billing.refund" }`}</Code>

            <H2>Handling them yourself</H2>
            <Code>{`import { InvalidTokenError, TokenExchangeError } from "@authcore/sdk";

try {
    await authcore.exchangeCodeForTokens({ code, codeVerifier });
} catch (err) {
    if (err instanceof TokenExchangeError) {
        console.error(err.status, err.responseBody); // e.g. 400 invalid_grant
    }
    throw err;
}`}</Code>
        </DocPage>
    );
}
