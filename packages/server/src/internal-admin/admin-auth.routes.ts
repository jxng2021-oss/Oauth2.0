import { Router } from "express";
import { authController } from "../users/auth.controller.js";
import { profileController } from "../users/profile.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { rateLimitByIp } from "../middleware/rate-limit.middleware.js";

// Finding SESSION-02 (part 2 of 2) / Ticket SEC-046 — aliases for the shared /users/* auth
// endpoints, mounted under /internal-admin specifically so the admin app's access/refresh
// cookies can be Path-scoped to /internal-admin (see lib/app-type.ts's appCookiePath) without
// breaking the admin frontend's own login/session-check/logout calls, which — like every other
// app — need to reach these actions somewhere. These delegate to the exact same controllers as
// /users/* (no logic duplication); this is purely an additional route surface for the admin
// app specifically to call instead of /users/*. Mounted before internalAdminRoutes in index.ts
// so these unauthenticated-by-default routes (login/verify-mfa) are never reached through that
// router's blanket `authenticate + requireInternalAdmin` gate.
export const adminAuthRoutes = Router();

adminAuthRoutes.post("/login", rateLimitByIp("auth"), authController.login);
adminAuthRoutes.post("/verify-mfa", rateLimitByIp("auth"), authController.verifyMfa);
adminAuthRoutes.post("/logout", authenticate, authController.logout);
adminAuthRoutes.get("/me", authenticate, profileController.getMe);
