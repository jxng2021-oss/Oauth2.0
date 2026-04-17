import { Router } from "express";
import { authController } from "./auth.controller";
import { profileController } from "./profile.controller";
import { authenticate } from "../middleware/auth.middleware";
import { rateLimitByIp, rateLimitByUser } from "../middleware/rate-limit.middleware";
import { verficationController } from "../email/verification.controller";
import { refreshTokenController } from "./refresh-token.controller";

export const userRoutes = Router();

// Public
userRoutes.post("/register", rateLimitByIp("auth"), authController.register);
userRoutes.post("/login", rateLimitByIp("auth"), authController.login);
userRoutes.post("/verify-mfa", rateLimitByIp("auth"), authController.verifyMfa);
userRoutes.post("/forgot-password", rateLimitByIp("sensitive"), profileController.forgotPassword);
userRoutes.post("/reset-password", rateLimitByIp("sensitive"), profileController.resetPassword);

// Authenticated
userRoutes.post("/logout", authenticate, authController.logout);
userRoutes.get("/me", authenticate, profileController.getMe);
userRoutes.put("/me", authenticate, rateLimitByUser("api"), profileController.updateMe);
userRoutes.post("/me/change-password", authenticate, rateLimitByUser("sensitive"), profileController.changePassword);
userRoutes.post("/me/send-verification", authenticate, verficationController.sendVerification);
userRoutes.get("/verify-email", verficationController.verifyEmail);

// MFA
userRoutes.get("/me/mfa/status", authenticate, profileController.getMfaStatus);
userRoutes.post("/me/mfa/setup", authenticate, profileController.setupMfa);
userRoutes.post("/me/mfa/enable", authenticate, profileController.enableMfa);
userRoutes.post("/me/mfa/disable", authenticate, rateLimitByUser("sensitive"), profileController.disableMfa);
userRoutes.post("/me/mfa/verify-backup", authenticate, profileController.verifyBackupCode);

// Get consents for current user (used by dashboard home)
userRoutes.get("/me/consents", authenticate, profileController.getConsents);

// Revoke a specific consent (used by third-party apps page)
userRoutes.delete("/me/consents/:clientId", authenticate, profileController.revokeConsent);

// Slient token refresh for frontend apps (Accounts & Console)
// Token refresh for frontend apps (Accounts & Console)
userRoutes.post("/refresh-token", refreshTokenController);