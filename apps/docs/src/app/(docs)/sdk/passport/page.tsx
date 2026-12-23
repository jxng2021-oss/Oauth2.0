import type { Metadata } from "next";
import DocPage from "@/components/doc-page";
import { Callout, Code, H2 } from "@/components/content";

export const metadata: Metadata = { title: "Passport strategy" };

export default function Page() {
    return (
        <DocPage
            title="Passport strategy"
            lead="If your app already authenticates with Passport, add AuthCore as one more strategy. It runs the same PKCE flow as the rest of the SDK."
        >
            <H2>Set it up</H2>
            <Code>{`import passport from "passport";
import { AuthCoreStrategy } from "@authcore/sdk/passport";

passport.use(new AuthCoreStrategy(
    authcore,
    { redirectUri: "http://localhost:3000/auth/callback", scope: "openid profile email" },
    (accessToken, refreshToken, idTokenClaims, userInfo, done) => {
        // Find or create the user in your own database here.
        done(null, userInfo);
    }
));`}</Code>

            <H2>Wire up the routes</H2>
            <Code>{`app.get("/auth/login", passport.authenticate("authcore"));

app.get(
    "/auth/callback",
    passport.authenticate("authcore", { failureRedirect: "/login" }),
    (req, res) => res.redirect("/dashboard")
);`}</Code>

            <H2>Requirements</H2>
            <ul>
                <li>The strategy stores <code>state</code>, <code>nonce</code> and <code>codeVerifier</code> in <code>req.session</code>, so configure <code>express-session</code> (or similar) first.</li>
                <li><code>passport</code> is your dependency, not the SDK&apos;s. The strategy follows Passport&apos;s interface without importing it.</li>
            </ul>
            <Callout kind="tip">
                Starting fresh? You don&apos;t need Passport. The <a href="/quickstart">quickstart</a> uses the SDK&apos;s own
                middleware, which also handles sessions and refresh.
            </Callout>
        </DocPage>
    );
}
