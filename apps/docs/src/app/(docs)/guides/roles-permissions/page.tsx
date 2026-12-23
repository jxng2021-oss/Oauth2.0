import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2, Step, Steps } from "@/components/content";

export const metadata: Metadata = { title: "Roles & permissions" };

export default function Page() {
    return (
        <DocPage
            title="Roles & permissions"
            lead="Define roles, permissions and groups for your application in the console, then gate routes on them with one line of middleware."
        >
            <H2>The model</H2>
            <ul>
                <li><strong>Permissions</strong> are fine-grained keys your code checks, like <code>billing.refund</code> or <code>reports.view</code>.</li>
                <li><strong>Roles</strong> bundle permissions under a name, like <code>admin</code> or <code>editor</code>.</li>
                <li><strong>Groups</strong> assign roles to many users at once.</li>
            </ul>
            <p>
                A user&apos;s <em>effective access</em> is every role they hold, directly or through a group, plus every
                permission those roles grant. All of this is per application.
            </p>

            <H2>Set it up</H2>
            <Steps>
                <Step title="Define permissions and roles">
                    <p>In the console, open your application&apos;s identity settings and create permissions, then roles that include them.</p>
                </Step>
                <Step title="Assign roles">
                    <p>Give roles to users directly, or add users to groups that carry roles.</p>
                </Step>
                <Step title="Check them in your routes">
                    <Code>{`import { requireAuth, requirePermission, requireRole } from "@authcore/sdk/middleware";

// ALL listed permissions are required
app.post("/billing/refund",
    requireAuth(authcore),
    requirePermission(authcore, "billing.refund"),
    refundHandler);

// ANY one of the listed roles is enough
app.get("/admin",
    requireAuth(authcore),
    requireRole(authcore, "admin", "owner"),
    adminHandler);`}</Code>
                </Step>
            </Steps>

            <H2>How it&apos;s resolved</H2>
            <p>
                Roles aren&apos;t stored in the access token. The middleware asks AuthCore for the user&apos;s current
                access, so changes made in the console take effect on the next request, not the next sign-in.
            </p>
            <Code lang="http" title="GET /oauth/effective-access">{`Authorization: Bearer <access_token>

200 OK
{ "roles": ["editor"], "permissions": ["billing.refund", "reports.view"] }`}</Code>
            <p>
                Within one request the result is cached on <code>req.authcoreEffectiveAccess</code>. Stacking
                <code>requireRole</code> and <code>requirePermission</code> on a route makes only one call.
            </p>

            <H2>Using access in a handler</H2>
            <p>After a <code>requireRole</code> or <code>requirePermission</code> guard, the resolved access is already on the request:</p>
            <Code>{`app.get("/reports",
    requireAuth(authcore),
    requirePermission(authcore, "reports.view"),
    (req, res) => {
        const { permissions } = req.authcoreEffectiveAccess!;
        res.json({ canExport: permissions.includes("reports.export") });
    });`}</Code>
            <Callout kind="note">
                Failed checks throw <code>InsufficientScopeError</code>, which <code>authcoreErrorHandler()</code> turns
                into a 403. A missing or invalid token gives a 401 instead.
            </Callout>
        </DocPage>
    );
}
