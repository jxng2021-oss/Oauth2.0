import { Router } from "express";
import { passkeyController } from "./passkey.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { rateLimitByIp, rateLimitByUser } from "../middleware/rate-limit.middleware.js";

export const passkeyRoutes = Router();

// Authenticated management (AuthCore dashboard account, not per-application)
passkeyRoutes.get("/me/passkeys", authenticate, passkeyController.list);
passkeyRoutes.post(
    "/me/passkeys/register/options",
    authenticate,
    rateLimitByUser("sensitive"),
    passkeyController.registerOptions
);
passkeyRoutes.post(
    "/me/passkeys/register/verify",
    authenticate,
    rateLimitByUser("sensitive"),
    passkeyController.registerVerify
);
passkeyRoutes.delete("/me/passkeys/:id", authenticate, rateLimitByUser("sensitive"), passkeyController.remove);

// Public login flow — usernameless/discoverable credential
passkeyRoutes.post("/login/passkey/options", rateLimitByIp("auth"), passkeyController.loginOptions);
passkeyRoutes.post("/login/passkey/verify", rateLimitByIp("auth"), passkeyController.loginVerify);
