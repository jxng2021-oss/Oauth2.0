import { Router, urlencoded } from "express";
import { authorizeController } from "./controllers/authorize.controller.js";
import { tokenController } from "./controllers/token.controller.js";
import { userinfoController } from "./controllers/userinfo.controller.js";
import { effectiveAccessController } from "./controllers/effective-access.controller.js";
import { revokeController } from "./controllers/revoke.controller.js";
import { federatedAuthController } from "./controllers/federated-auth.controller.js";
import { securityStepController } from "./controllers/security-step.controller.js";
import { authenticate } from "../middleware/oauth-auth.middleware.js";
import { rateLimitByIp, rateLimitByUser } from "../middleware/rate-limit.middleware.js";
import { ssoController } from "../sso/sso.controller.js";
import { profileController } from "../users/profile.controller.js";
import { passkeyController } from "../passkeys/passkey.controller.js";
import { securityVerificationController } from "../security/security-verification.controller.js";

export const oauthRoutes = Router();

// application/x-www-form-urlencoded parsing is intentionally NOT mounted globally (see
// docs/security/INFRASTRUCTURE-OPERATIONS-REVIEW.md Finding API-01 / SECURITY-REMEDIATION-BACKLOG.md
// Ticket SEC-021) — a global urlencoded parser is what let a bare cross-site HTML form submit
// to any state-changing endpoint with no CORS preflight involved at all. These two routes are
// the sole confirmed legitimate consumers: RFC 6749/RFC 7009 both specify
// application/x-www-form-urlencoded for the token and revocation endpoints, and
// packages/authcore-sdk actually sends that content-type here. Neither route relies on ambient
// browser cookies for authentication (client credentials/PKCE, or a Bearer token), so scoping
// the parser to just these two doesn't reopen the CSRF surface this ticket closes elsewhere.
const oauthFormBody = urlencoded({ extended: false });

// Authorization Flow

// Client app initiates OAuth flow
oauthRoutes.get("/authorize", rateLimitByIp("api"), authorizeController.authorize);

// Accounts app calls this after user authenticates. Requires the caller's own authenticated
// session/access token — the acting user is always req.user.id, never a client-supplied value
// (see docs/security/OAUTH-OIDC-SECURITY-REVIEW.md Finding OAUTH-01).
oauthRoutes.post("/callback", rateLimitByIp("api"), authenticate, authorizeController.callback);

// Accounts app calls this after user approves consent. Same authentication requirement as
// /callback above.
oauthRoutes.post("/consent", rateLimitByIp("api"), authenticate, authorizeController.consent);

// Token endpoints
oauthRoutes.post("/token", rateLimitByIp("auth"), oauthFormBody, tokenController.issueToken);

// Resource endpoints
oauthRoutes.get("/userinfo", authenticate, userinfoController.getUserInfo);
// OpenID Connect Core 5.3.1: the UserInfo endpoint MUST support POST as well as GET. A Bearer
// request is exempt from the CSRF checks (no ambient credentials), so clients can POST it as-is.
oauthRoutes.post("/userinfo", authenticate, userinfoController.getUserInfo);
oauthRoutes.get("/effective-access", authenticate, effectiveAccessController.getEffectiveAccess);

// Revocation
oauthRoutes.post("/revoke", authenticate, oauthFormBody, revokeController.revoke);

// Consent denied. Authenticated for consistency with /callback and /consent above, even though
// this handler doesn't act on a specific user identity.
oauthRoutes.post("/deny", rateLimitByIp("api"), authenticate, authorizeController.deny);

// SSO account picker (browser recognized on multiple accounts within the last 30 days)
oauthRoutes.get("/sso/accounts", rateLimitByIp("api"), ssoController.listAccounts);
oauthRoutes.post("/sso/select", rateLimitByIp("api"), ssoController.selectAccount);

// Federated identity (per-application "Continue with Google/GitHub", using the developer's
// own OAuth app credentials) — one shared callback handles every application; see
// federated-identity.service.ts for why.
oauthRoutes.get("/providers/:provider/start", rateLimitByIp("api"), federatedAuthController.start);
oauthRoutes.get("/providers/:provider/callback", rateLimitByIp("api"), federatedAuthController.callback);

// Application-level MFA/Passkey enrollment & verification — hit by the hosted oauth app's
// /security/* pages when continueAuthorization() redirects there instead of straight to consent.
// Gated by the security-step:pending Redis record (set by continueAuthorization), not a Bearer
// token — there's no dashboard session yet at this point in the flow.
oauthRoutes.post("/security/enroll/mfa/start", rateLimitByIp("sensitive"), securityStepController.startMfaEnrollment);
oauthRoutes.post(
    "/security/enroll/mfa/confirm",
    rateLimitByIp("sensitive"),
    securityStepController.confirmMfaEnrollment
);
oauthRoutes.post("/security/verify/mfa", rateLimitByIp("sensitive"), securityStepController.verifyMfa);
oauthRoutes.post(
    "/security/enroll/passkey/start",
    rateLimitByIp("sensitive"),
    securityStepController.startPasskeyEnrollment
);
oauthRoutes.post(
    "/security/enroll/passkey/confirm",
    rateLimitByIp("sensitive"),
    securityStepController.confirmPasskeyEnrollment
);
oauthRoutes.post(
    "/security/verify/passkey/start",
    rateLimitByIp("sensitive"),
    securityStepController.startPasskeyVerification
);
oauthRoutes.post(
    "/security/verify/passkey/confirm",
    rateLimitByIp("sensitive"),
    securityStepController.confirmPasskeyVerification
);
oauthRoutes.post("/security/skip", rateLimitByIp("api"), securityStepController.skip);

// Self-service MFA/passkey management for an already-authenticated end-user, callable by a
// third-party backend via `@authcore/sdk` with the user's own access token — same controllers
// the accounts dashboard uses (../users/profile.controller, ../passkeys/passkey.controller,
// ../security/security-verification.controller), just mounted behind the Bearer-token-capable
// `authenticate` above instead of the dashboard's session-cookie-only one. Both middlewares
// populate the same `req.user` shape, so no controller changes were needed.
oauthRoutes.post(
    "/account/security-verification/request",
    authenticate,
    rateLimitByUser("sensitive"),
    securityVerificationController.request
);
oauthRoutes.post(
    "/account/security-verification/confirm",
    authenticate,
    rateLimitByUser("sensitive"),
    securityVerificationController.confirm
);

oauthRoutes.post("/account/mfa/setup", authenticate, profileController.setupMfa);
oauthRoutes.post("/account/mfa/enable", authenticate, profileController.enableMfa);
oauthRoutes.post("/account/mfa/disable", authenticate, rateLimitByUser("sensitive"), profileController.disableMfa);

oauthRoutes.get("/account/passkeys", authenticate, passkeyController.list);
oauthRoutes.post(
    "/account/passkeys/register/options",
    authenticate,
    rateLimitByUser("sensitive"),
    passkeyController.registerOptions
);
oauthRoutes.post(
    "/account/passkeys/register/verify",
    authenticate,
    rateLimitByUser("sensitive"),
    passkeyController.registerVerify
);
oauthRoutes.delete("/account/passkeys/:id", authenticate, rateLimitByUser("sensitive"), passkeyController.remove);
