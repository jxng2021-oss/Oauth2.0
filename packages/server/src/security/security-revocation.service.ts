import { sessionService } from "../session/session.service.js";
import { tokenService } from "../token/index.js";
import { auditService } from "../audit/audit.service.js";

// Shared "revoke everything for this user" primitive (Finding SESSION-05, Ticket SEC-051) —
// consolidates what were three separate implementations of the same session+token revocation
// logic (user.service.ts's changePassword/resetPassword cascade from SEC-024,
// internal-admin/users.service.ts's suspend() from SEC-049, and session.controller.ts's
// self-service "revoke all sessions" action, which previously only touched UserSession rows and
// left any stolen refresh token free to keep silently minting fresh access tokens via silent
// refresh). Every UserSession, RefreshToken, and outstanding AccessToken for this user is
// revoked unconditionally, including whichever one is making the current request — the caller is
// expected to establish a fresh session/token set afterward, same as after any other forced
// logout, matching the precedent already established by SEC-024's own revocation.
export type SecurityRevocationTrigger = "password_change" | "password_reset" | "revoke_all_sessions" | "admin_suspend";

export const securityRevocationService = {

    async revokeAllForUser(
        userId: string,
        trigger: SecurityRevocationTrigger,
        ip?: string,
        userAgent?: string
    ): Promise<{ sessionsRevoked: number; refreshTokensRevoked: number; accessTokensBlacklisted: number }> {

        const [sessionsRevoked, tokenRevocation] = await Promise.all([
            sessionService.revokeAllUserSessions(userId),
            tokenService.revokeAllUserTokens(userId),
        ]);

        const counts = {
            sessionsRevoked,
            refreshTokensRevoked: tokenRevocation.refreshTokensRevoked,
            accessTokensBlacklisted: tokenRevocation.accessTokensBlacklisted,
        };

        await auditService.logSecurityRevocationCascade(userId, trigger, counts, ip, userAgent);

        return counts;
    },
};
