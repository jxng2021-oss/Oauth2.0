import { Router } from "express";
import { authorizeController } from "./controllers/authorize.controller";
import { tokenController } from "./controllers/token.controller";
import { userinfoController } from "./controllers/userinfo.controller";
import { revokeController } from "./controllers/revoke.controller";
import { authenticate } from "../middleware/oauth-auth.middleware";
import { rateLimitByIp } from "../middleware/rate-limit.middleware";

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