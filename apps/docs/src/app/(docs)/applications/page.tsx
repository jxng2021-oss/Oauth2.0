import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, H2, Step, Steps, Table } from "@/components/content";
import { CONSOLE_URL } from "@/lib/nav";

export const metadata: Metadata = { title: "Register an application" };

export default function Page() {
    return (
        <DocPage
            title="Register an application"
            lead="Every app that signs users in through AuthCore is registered in the console. Registration gives you a client ID, an optional secret, and a place to configure how sign-in works."
        >
            <H2>Create it in the console</H2>
            <Steps>
                <Step title="Open Applications">
                    <p>Sign in to the <a href={CONSOLE_URL}>console</a>, open <strong>Applications</strong> and choose <strong>Create application</strong>.</p>
                </Step>
                <Step title="Describe it">
                    <p>Give it a name, description and logo. Users see these on the sign-in and consent pages.</p>
                </Step>
                <Step title="Pick a client type">
                    <p>This decides whether a client secret is issued. See the table below.</p>
                </Step>
                <Step title="Add redirect URIs">
                    <p>
                        List every URL AuthCore may send users back to, exactly: scheme, host, port and path. For the
                        quickstart that&apos;s <code>http://localhost:3000/auth/callback</code>.
                    </p>
                </Step>
                <Step title="Copy your credentials">
                    <p>
                        The <strong>Client ID</strong> is public and safe to put in frontend code. A confidential app also
                        gets a <strong>Client Secret</strong>, which is shown when it&apos;s created or rotated. Store it on
                        your server only.
                    </p>
                </Step>
            </Steps>

            <H2>Client types</H2>
            <Table
                head={["Type", "Secret", "Use it for"]}
                rows={[
                    [<code key="c">CONFIDENTIAL</code>, "Issued", "Server-side apps that can keep a secret, such as Express. Required for the @authcore/sdk code exchange, which sends the secret."],
                    [<code key="p">PUBLIC</code>, "None", "Apps that can't keep a secret, like a single-page or mobile app. They rely on PKCE alone."],
                ]}
            />

            <H2>Redirect URIs must match exactly</H2>
            <p>
                AuthCore compares the <code>redirect_uri</code> in each request with your registered list, character for
                character. <code>http://localhost:3000/auth/callback</code> and <code>http://localhost:3000/auth/callback/</code>
                are different URIs, and so are different ports.
            </p>
            <Callout kind="warning">
                Register a separate redirect URI for each environment (local, staging, production) instead of
                reusing one, so a development build can never receive production codes.
            </Callout>

            <H2>What else you can configure</H2>
            <Table
                head={["Setting", "What it controls"]}
                rows={[
                    ["Sign-in methods", "Which options the hosted page offers: email, phone, username, Google and GitHub."],
                    ["Appearance", "The theme of the hosted sign-in, consent and account-picker pages."],
                    ["Two-step verification & passkeys", "Whether they're offered, and whether they're optional or required for this app."],
                    ["Social providers", "Your own Google and GitHub OAuth credentials, encrypted at rest."],
                    ["Scopes", "Which scopes this client may request."],
                    ["Token lifetimes", "Access and refresh token lifetimes, and whether refresh tokens rotate."],
                    ["Roles & permissions", "The roles, permissions and groups your routes can check. See Roles & permissions."],
                    ["Webhooks & API keys", "Event subscriptions and API keys for this client."],
                ]}
            />
        </DocPage>
    );
}
