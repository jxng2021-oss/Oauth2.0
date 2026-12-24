import { Router } from "express";
import { authController } from "./auth.controller.js";
import { profileController } from "./profile.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { rateLimitByIp, rateLimitByUser } from "../middleware/rate-limit.middleware.js";
import { verficationController } from "../email/verification.controller.js";
import { securityVerificationController } from "../security/security-verification.controller.js";

export const userRoutes = Router();

// Public
// Signup is two steps: /signup/start emails a 6-digit code; /signup/verify confirms it and
// is the only place a User row actually gets created. No account can exist unverified.
userRoutes.post("/signup/start", rateLimitByIp("auth"), authController.startSignup);
userRoutes.post("/signup/verify", rateLimitByIp("sensitive"), authController.verifySignup);
userRoutes.post("/signup/resend", rateLimitByIp("sensitive"), authController.resendSignupCode);
userRoutes.post("/login", rateLimitByIp("auth"), authController.login);
userRoutes.post("/verify-mfa", rateLimitByIp("auth"), authController.verifyMfa);
userRoutes.post("/forgot-password", rateLimitByIp("sensitive"), profileController.forgotPassword);
userRoutes.post("/reset-password", rateLimitByIp("sensitive"), profileController.resetPassword);

// Sign in with Google
userRoutes.get("/auth/google", rateLimitByIp("auth"), authController.googleLogin);
userRoutes.get("/auth/google/callback", rateLimitByIp("auth"), authController.googleCallback);

// Sign in with GitHub
userRoutes.get("/auth/github", rateLimitByIp("auth"), authController.githubLogin);
userRoutes.get("/auth/github/callback", rateLimitByIp("auth"), authController.githubCallback);

// Authenticated
userRoutes.post("/logout", authenticate, authController.logout);
userRoutes.get("/me", authenticate, profileController.getMe);
userRoutes.put("/me", authenticate, rateLimitByUser("api"), profileController.updateMe);
userRoutes.post("/me/change-password", authenticate, rateLimitByUser("sensitive"), profileController.changePassword);
// Rate limited (Finding EMAIL-01, Ticket SEC-027) — previously carried no throttle at all,
// unlike every other sensitive/email-sending route in this file. Both use "sensitive" (5
// req/15min), matching this file's existing pattern for the other token-consuming/email-
// triggering routes (/signup/verify, /forgot-password, /reset-password): /me/send-verification
// is authenticated and triggers an external email send on every call (unbounded resend volume
// otherwise); /verify-email's token isn't brute-forceable (256-bit entropy, per
// AUTHENTICATION-SESSION-REVIEW.md §13), but the route should still follow the same
// never-leave-a-public-auth-adjacent-endpoint-unthrottled pattern as its siblings.
userRoutes.post(
    "/me/send-verification",
    authenticate,
    rateLimitByUser("sensitive"),
    verficationController.sendVerification
);
userRoutes.post("/me/onboarding-complete", authenticate, profileController.completeOnboarding);
userRoutes.get("/verify-email", rateLimitByIp("sensitive"), verficationController.verifyEmail);

// Gates enabling MFA / registering a passkey behind a 6-digit code emailed to the account
// owner — request sends the code, confirm verifies it and unlocks the actual setup endpoint
// (mfa/setup or passkeys/register/options) for a short window.
userRoutes.post(
    "/me/security-verification/request",
    authenticate,
    rateLimitByUser("sensitive"),
    securityVerificationController.request
);
userRoutes.post(
    "/me/security-verification/confirm",
    authenticate,
    rateLimitByUser("sensitive"),
    securityVerificationController.confirm
);

// MFA
userRoutes.get("/me/mfa/status", authenticate, profileController.getMfaStatus);
userRoutes.post("/me/mfa/setup", authenticate, rateLimitByUser("sensitive"), profileController.setupMfa);
userRoutes.post("/me/mfa/enable", authenticate, rateLimitByUser("sensitive"), profileController.enableMfa);
userRoutes.post("/me/mfa/disable", authenticate, rateLimitByUser("sensitive"), profileController.disableMfa);
userRoutes.post(
    "/me/mfa/verify-backup",
    authenticate,
    rateLimitByUser("sensitive"),
    profileController.verifyBackupCode
);

// Get consents for current user (used by dashboard home)
userRoutes.get("/me/consents", authenticate, profileController.getConsents);

// Revoke a specific consent (used by third-party apps page)
userRoutes.delete("/me/consents/:clientId", authenticate, profileController.revokeConsent);
