import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Card, Cards, H2, Table } from "@/components/content";

export const metadata: Metadata = { title: "Introduction" };

export default function Page() {
    return (
        <DocPage
            title="Introduction"
            lead="AuthCore is a self-hosted OAuth 2.0 and OpenID Connect identity provider. It signs your users in on its own hosted pages and hands your app a signed token, so your code never touches a password."
        >
            <H2>What AuthCore does for you</H2>
            <p>
                Every app that has users ends up rebuilding the same things: a login form, password storage,
                email verification, two-step codes, social sign-in, sessions, and the security work around all
                of it. AuthCore does that once, for every app you ship.
            </p>
            <ul>
                <li><strong>Hosted sign-in.</strong> Sign-in, sign-up, account picker and consent pages, themed per application.</li>
                <li><strong>Strong authentication.</strong> Passwords checked against known breaches, authenticator-app codes with backup codes, and passkeys.</li>
                <li><strong>Social sign-in.</strong> Google and GitHub, using your own OAuth apps, with the credentials encrypted at rest.</li>
                <li><strong>Standard tokens.</strong> RS256-signed JWTs that any OAuth/OIDC library can verify, with rotating refresh tokens.</li>
                <li><strong>A console.</strong> Register apps, configure redirect URIs and sign-in methods, rotate secrets and keys, manage webhooks, and read the audit log.</li>
            </ul>

            <H2>How the pieces fit</H2>
            <p>An AuthCore deployment is one API server and a few web apps around it:</p>
            <Table
                head={["Part", "Who uses it", "What it's for"]}
                rows={[
                    [<strong key="a">AuthCore server</strong>, "Everything", "The OAuth/OIDC API: authorize, token, userinfo, revoke, discovery and keys. Stores users in Postgres, short-lived state in Redis."],
                    [<strong key="b">Hosted sign-in pages</strong>, "Your users", "Where your app sends people to sign in, verify and consent."],
                    [<strong key="c">Console</strong>, "You, the developer", "Register and configure applications, keys, webhooks and roles."],
                    [<strong key="d">Accounts</strong>, "Your users", "Users manage their own profile, passwords, two-step verification, passkeys and sessions."],
                    [<strong key="e"><code>@authcore/sdk</code></strong>, "Your backend", "Runs the sign-in flow, verifies tokens and manages sessions in a Node/Express app."],
                ]}
            />

            <H2>One sign-in, in one paragraph</H2>
            <p>
                Your app redirects the user to AuthCore with its <code>client_id</code> and a PKCE challenge. AuthCore
                checks who they are and asks them to consent, then redirects back to your app with a short-lived
                authorization <code>code</code>. Your backend swaps that code (plus the PKCE verifier) for tokens,
                verifies the ID token, and starts a session. From then on, every request carries an access token your
                app can verify with AuthCore&apos;s public keys, without calling AuthCore at all.
            </p>
            <Callout kind="tip">
                Want to see each step in detail? Read <a href="/concepts/sign-in-flow">The sign-in flow</a>.
            </Callout>

            <H2>Standards</H2>
            <p>
                AuthCore implements the Authorization Code grant with PKCE (S256 only), the refresh-token grant,
                OpenID Connect discovery, JWKS, UserInfo and RFC 7009 token revocation. Anything that speaks those
                protocols can integrate with it. The SDK just makes the common path short.
            </p>

            <H2>Where to go next</H2>
            <Cards>
                <Card href="/quickstart" title="Quickstart: Express">Add sign-in to an Express app in four steps.</Card>
                <Card href="/applications" title="Register an application">Get a client ID and set your redirect URIs.</Card>
                <Card href="/concepts/tokens" title="Tokens">What&apos;s inside the tokens your app receives.</Card>
            </Cards>
        </DocPage>
    );
}
