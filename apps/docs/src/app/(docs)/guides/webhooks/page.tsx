import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, Table } from "@/components/content";

export const metadata: Metadata = { title: "Webhooks" };

export default function Page() {
    return (
        <DocPage
            title="Webhooks"
            lead="AuthCore can POST a signed event to your backend when tokens are issued or revoked, consents change, or applications are updated."
        >
            <H2>Subscribe</H2>
            <p>
                In the console, open your application&apos;s client and add a webhook: the HTTPS URL to call and the
                events you want. AuthCore generates a signing secret for the subscription. Keep it on your server.
            </p>

            <H2>Events</H2>
            <Table
                head={["Event", "Sent when", "data"]}
                rows={[
                    [<code key="1">token.issued</code>, "A user completes sign-in and tokens are issued", <code key="1d">{"{ clientId, userId, scope }"}</code>],
                    [<code key="2">token.refreshed</code>, "A refresh token is exchanged", <code key="2d">{"{ clientId }"}</code>],
                    [<code key="3">token.revoked</code>, "A token is revoked, e.g. on logout", <code key="3d">{"{ clientId, userId }"}</code>],
                    [<code key="4">session.revoked</code>, "A user ends one of their sessions", <code key="4d">{"{ clientId, userId, sessionId }"}</code>],
                    [<code key="5">consent.granted</code>, "A user approves your app", "-"],
                    [<code key="6">consent.revoked</code>, "A user withdraws consent", "-"],
                    [<code key="7">consent.suspended / unsuspended</code>, "An admin suspends or restores a consent", "-"],
                    [<code key="8">consent.deleted</code>, "A consent is removed", "-"],
                    [<code key="9">user.created</code>, "A user account is created", "-"],
                    [<code key="10">application.created / updated / deleted</code>, "Your application changes in the console", "-"],
                ]}
            />

            <H2>What a delivery looks like</H2>
            <Code lang="http" title="POST https://your-app.com/webhooks/authcore">{`Content-Type: application/json
X-Webhook-Signature: 5d41402abc4b2a76b9719d911017c592…

{
  "id": "6f1c2c9e-8d2b-4a3f-9a51-0c1e2b7f4d10",
  "event": "token.issued",
  "timestamp": "2026-12-04T15:12:27.000Z",
  "data": { "clientId": "…", "userId": "…", "scope": "openid profile email" }
}`}</Code>
            <p>
                The signature is a hex-encoded HMAC-SHA256 of the <strong>raw request body</strong>, keyed with your
                subscription&apos;s secret. Use <code>id</code> to ignore events you&apos;ve already processed.
            </p>

            <H2>Verify with Express</H2>
            <Code>{`import express from "express";
import { verifyWebhook } from "@authcore/sdk/middleware";

app.post(
    "/webhooks/authcore",
    express.raw({ type: "application/json" }),            // must run first
    verifyWebhook(process.env.AUTHCORE_WEBHOOK_SECRET!),
    (req, res) => {
        const { event, data } = req.body;                 // verified and parsed
        res.sendStatus(200);
    }
);`}</Code>
            <Callout kind="warning" title="Use the raw body">
                <code>express.json()</code> alone won&apos;t work. Signature checks need the exact bytes AuthCore signed,
                and re-serialized JSON can differ in key order or whitespace. Mount <code>express.raw()</code> on the
                webhook route.
            </Callout>

            <H2>Verify anywhere else</H2>
            <Code>{`import { verifyWebhookSignature } from "@authcore/sdk";

const ok = verifyWebhookSignature(rawBody, req.headers["x-webhook-signature"], secret);
if (!ok) return reply(400);`}</Code>

            <H2>Retries</H2>
            <p>
                A delivery succeeds when your endpoint answers with a 2xx status. Otherwise AuthCore retries, up to 3
                attempts in total, waiting 1 second and then 5 seconds between them. Each attempt&apos;s status is
                recorded and shown in the console. Respond quickly, and do slow work in the background.
            </p>
        </DocPage>
    );
}
