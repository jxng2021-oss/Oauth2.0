import { sessionService } from "../session/session.service.js";
import { tokenService } from "../token/index.js";
import { auditService } from "../audit/audit.service.js";
export const securityRevocationService = {
    async revokeAllForUser(userId, trigger, ip, userAgent) {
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
