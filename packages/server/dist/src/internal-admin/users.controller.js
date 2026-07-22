import { internalAdminUsersService, } from "./users.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";
export const internalAdminUsersController = {
    async list(req, res, next) {
        try {
            const { page = 1, limit = 20, search, status, role, createdRange, createdFrom, createdTo, lastLoginRange, } = req.query;
            const result = await internalAdminUsersService.list({
                page: Number(page),
                limit: Number(limit),
                search: search,
                status: status,
                role: role,
                createdRange: createdRange,
                createdFrom: createdFrom,
                createdTo: createdTo,
                lastLoginRange: lastLoginRange,
            });
            res.json(result);
        }
        catch (err) {
            next(err);
        }
    },
    async getDetail(req, res, next) {
        try {
            const detail = await internalAdminUsersService.getDetail(req.params.id);
            res.json(detail);
        }
        catch (err) {
            next(err);
        }
    },
    async suspend(req, res, next) {
        try {
            const ip = req.ip;
            const userAgent = req.get("User-Agent");
            const { user, sessionsRevoked, refreshTokensRevoked, accessTokensBlacklisted } = await internalAdminUsersService.suspend(req.params.id, ip, userAgent);
            await adminAuditService.logAdminEvent({
                event: "USER_SUSPENDED", actorId: req.user.id, targetUserId: user.id,
                metadata: { sessionsRevoked, refreshTokensRevoked, accessTokensBlacklisted },
                ip, userAgent,
            });
            res.json({ message: "User suspended", user, sessionsRevoked, refreshTokensRevoked, accessTokensBlacklisted });
        }
        catch (err) {
            next(err);
        }
    },
    async unsuspend(req, res, next) {
        try {
            const user = await internalAdminUsersService.unsuspend(req.params.id);
            await adminAuditService.logAdminEvent({
                event: "USER_UNSUSPENDED", actorId: req.user.id, targetUserId: user.id,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "User unsuspended", user });
        }
        catch (err) {
            next(err);
        }
    },
    async remove(req, res, next) {
        try {
            const targetUserId = req.params.id;
            await internalAdminUsersService.delete(targetUserId);
            await adminAuditService.logAdminEvent({
                event: "USER_DELETED", actorId: req.user.id, targetUserId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "User deleted" });
        }
        catch (err) {
            next(err);
        }
    },
    async forcePasswordReset(req, res, next) {
        try {
            const targetUserId = req.params.id;
            await internalAdminUsersService.forcePasswordReset(targetUserId, req.ip, req.get("User-Agent"));
            await adminAuditService.logAdminEvent({
                event: "FORCE_PASSWORD_RESET", actorId: req.user.id, targetUserId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Password reset email sent" });
        }
        catch (err) {
            next(err);
        }
    },
    async requireEmailVerification(req, res, next) {
        try {
            const targetUserId = req.params.id;
            await internalAdminUsersService.requireEmailVerification(targetUserId);
            await adminAuditService.logAdminEvent({
                event: "EMAIL_VERIFICATION_REQUIRED", actorId: req.user.id, targetUserId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Email marked unverified and a new verification email was sent" });
        }
        catch (err) {
            next(err);
        }
    },
    async revokeSessions(req, res, next) {
        try {
            const targetUserId = req.params.id;
            await internalAdminUsersService.revokeSessions(targetUserId);
            await adminAuditService.logAdminEvent({
                event: "SESSIONS_REVOKED", actorId: req.user.id, targetUserId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Sessions revoked" });
        }
        catch (err) {
            next(err);
        }
    },
};
