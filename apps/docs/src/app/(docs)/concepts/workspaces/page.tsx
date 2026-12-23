import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, Table } from "@/components/content";

export const metadata: Metadata = { title: "Workspaces & applications" };

export default function Page() {
    return (
        <DocPage
            title="Workspaces & applications"
            lead="Everything you configure in AuthCore lives in a three-level hierarchy: workspaces contain applications, and applications contain one or more OAuth clients."
        >
            <H2>The hierarchy</H2>
            <Code lang="text" title="Structure">{`Workspace            e.g. "Acme" (dev / staging / prod)
└── Application      e.g. "Northwind": the product users sign in to
    ├── OAuth client e.g. "Web"     → client_id, redirect URIs, keys
    └── OAuth client e.g. "iOS"     → client_id, redirect URIs, keys`}</Code>

            <H2>Workspaces</H2>
            <p>
                A workspace groups related applications: one per company, client or environment. Each has a name,
                a unique slug, a logo and a stage label (<code>dev</code>, <code>staging</code> or <code>prod</code>).
                You can switch between workspaces in the console.
            </p>

            <H2>Applications</H2>
            <p>An application is a product your users sign in to. Everything about <em>how</em> people sign in is set here:</p>
            <Table
                head={["Belongs to the application", "Why it's here"]}
                rows={[
                    ["Name, logo, website", "Shown on the hosted sign-in and consent pages."],
                    ["Sign-in methods & appearance", "Same experience whichever client the user arrives from."],
                    ["Two-step and passkey policies", "Security rules apply to the product, not a platform."],
                    ["Google / GitHub credentials", "One set of social providers per product."],
                    ["Roles, permissions & groups", "Authorization is per product."],
                    ["User consents", "Users consent to a product once."],
                    ["Audit log", "Every sign-in and change, in one timeline."],
                ]}
            />

            <H2>OAuth clients</H2>
            <p>
                A client is one way into an application: your web app, an iOS app, a CLI. Each has its own
                credentials and protocol settings:
            </p>
            <Table
                head={["Belongs to the client", "Notes"]}
                rows={[
                    [<code key="1">client_id</code>, "Public identifier, sent on every OAuth request."],
                    ["Client type & secret", "Confidential clients get a secret; public clients rely on PKCE."],
                    ["Redirect URIs", "Exact-match list of where codes may be sent."],
                    ["Allowed scopes", "The most this client may ask for."],
                    ["Token lifetimes & rotation", "Per-client overrides of the server defaults."],
                    ["Signing keys", "Each client signs its own tokens. See Signing keys & JWKS."],
                    ["Webhooks & API keys", "Event subscriptions and keys, scoped to the client."],
                ]}
            />

            <Callout kind="tip">
                Building a web app and a mobile app for the same product? Create <strong>one application</strong>
                with <strong>two clients</strong>. Users get one consent, one set of roles and one audit trail, while
                each platform keeps its own credentials and keys.
            </Callout>
        </DocPage>
    );
}
