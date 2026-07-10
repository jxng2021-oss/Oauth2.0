import { Router } from "express";
import { headlessController } from "./headless.controller";
import { headlessMeController } from "./headless-me.controller";
import { headlessCors, resolveHeadlessClient } from "./headless.middleware";
import { authenticate as bearerAuthenticate } from "../../middleware/oauth-auth.middleware";
import { rateLimitByIp, rateLimitByUser } from "../../middleware/rate-limit.middleware";
import { profileController } from "../../users/profile.controller";
import { passkeyController } from "../../passkeys/passkey.controller";
export const headlessRoutes = Router();
headlessRoutes.use(headlessCors);
// Needs to know which application is authenticating (issues tokens scoped to it).
headlessRoutes.post("/login", rateLimitByIp("auth"), resolveHeadlessClient, headlessController.login);
headlessRoutes.post("/passkey/login/verify", rateLimitByIp("auth"), resolveHeadlessClient, headlessController.passkeyLoginVerify);
headlessRoutes.post("/signup/verify", rateLimitByIp("sensitive"), resolveHeadlessClient, headlessController.signupVerify);
headlessRoutes.post("/magic-link/request", rateLimitByIp("sensitive"), resolveHeadlessClient, headlessController.magicLinkRequest);
// Client-agnostic — the calling application is either not yet relevant (signup start, passkey
// options) or already encoded in server-side state (MFA pending, the magic-link token itself,
// the refresh token's own record).
headlessRoutes.post("/mfa/verify", rateLimitByIp("auth"), headlessController.verifyMfa);
headlessRoutes.post("/passkey/login/options", rateLimitByIp("auth"), headlessController.passkeyLoginOptions);
headlessRoutes.post("/signup/start", rateLimitByIp("auth"), headlessController.signupStart);
headlessRoutes.post("/magic-link/verify", rateLimitByIp("auth"), headlessController.magicLinkVerify);
headlessRoutes.post("/refresh", rateLimitByIp("api"), headlessController.refresh);
// Social bridge — /start is a full-page redirect (client resolved from query params, not the
// header); /exchange is a normal fetch call once the app's own redirect page has the code.
headlessRoutes.get("/social/:provider/start", rateLimitByIp("auth"), headlessController.socialStart);
headlessRoutes.post("/social/exchange", rateLimitByIp("auth"), headlessController.socialExchange);
// ── Authenticated account management (<UserProfile/>) ──
// Bearer-token authenticated (bearerAuthenticate accepts Authorization: Bearer <access_token>,
// unlike the dashboard's cookie-only authenticate) — third-party end users have no AuthCore
// dashboard session, just the OAuthClient-scoped access token issued above.
headlessRoutes.get("/me", bearerAuthenticate, profileController.getMe);
headlessRoutes.put("/me", bearerAuthenticate, rateLimitByUser("api"), profileController.updateMe);
headlessRoutes.post("/me/change-password", bearerAuthenticate, rateLimitByUser("sensitive"), profileController.changePassword);
headlessRoutes.get("/me/mfa/status", bearerAuthenticate, profileController.getMfaStatus);
headlessRoutes.post("/me/mfa/setup", bearerAuthenticate, profileController.setupMfa);
headlessRoutes.post("/me/mfa/enable", bearerAuthenticate, profileController.enableMfa);
headlessRoutes.post("/me/mfa/disable", bearerAuthenticate, rateLimitByUser("sensitive"), profileController.disableMfa);
headlessRoutes.post("/me/mfa/verify-backup", bearerAuthenticate, profileController.verifyBackupCode);
headlessRoutes.get("/me/passkeys", bearerAuthenticate, passkeyController.list);
headlessRoutes.post("/me/passkeys/register/options", bearerAuthenticate, rateLimitByUser("sensitive"), passkeyController.registerOptions);
headlessRoutes.post("/me/passkeys/register/verify", bearerAuthenticate, rateLimitByUser("sensitive"), passkeyController.registerVerify);
headlessRoutes.delete("/me/passkeys/:id", bearerAuthenticate, rateLimitByUser("sensitive"), passkeyController.remove);
headlessRoutes.get("/me/sessions", bearerAuthenticate, headlessMeController.listSessions);
headlessRoutes.delete("/me/sessions/:id", bearerAuthenticate, rateLimitByUser("sensitive"), headlessMeController.revokeSession);
