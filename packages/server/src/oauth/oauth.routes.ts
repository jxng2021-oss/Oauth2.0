import { Router } from "express";
import { authorizeController } from "./controllers/authorize.controller";
import { tokenController } from "./controllers/token.controller";
import { userinfoController } from "./controllers/userinfo.controller";
import { revokeController } from "./controllers/revoke.controller";
import { federatedAuthController } from "./controllers/federated-auth.controller";
import { authenticate } from "../middleware/oauth-auth.middleware";
import { rateLimitByIp } from "../middleware/rate-limit.middleware";
import { ssoController } from "../sso/sso.controller";

export const oauthRoutes = Router();

// Authorization Flow

// Client app initiates OAuth flow
oauthRoutes.get("/authorize", rateLimitByIp("api"), authorizeController.authorize);

// Accounts app calls this after user authenticates
oauthRoutes.post("/callback", rateLimitByIp("api"), authorizeController.callback);

// Accounts app calls this after user approves consent
oauthRoutes.post("/consent", rateLimitByIp("api"), authorizeController.consent);

// Token endpoints
oauthRoutes.post("/token", rateLimitByIp("auth"), tokenController.issueToken);

// Resource endpoints
oauthRoutes.get("/userinfo", authenticate, userinfoController.getUserInfo);

// Revocation 
oauthRoutes.post("/revoke", authenticate, revokeController.revoke);

// Consent denied
oauthRoutes.post("/deny", rateLimitByIp("api"), authorizeController.deny);

// SSO account picker (browser recognized on multiple accounts within the last 30 days)
oauthRoutes.get("/sso/accounts", rateLimitByIp("api"), ssoController.listAccounts);
oauthRoutes.post("/sso/select", rateLimitByIp("api"), ssoController.selectAccount);

// Federated identity (per-application "Continue with Google/GitHub", using the developer's
// own OAuth app credentials) — one shared callback handles every application; see
// federated-identity.service.ts for why.
oauthRoutes.get("/providers/:provider/start", rateLimitByIp("api"), federatedAuthController.start);
oauthRoutes.get("/providers/:provider/callback", rateLimitByIp("api"), federatedAuthController.callback);