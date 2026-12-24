import { Request, Response, NextFunction } from "express";
import { sessionService } from "./session.service.js";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { permissionService } from "../admin-rbac/permission.service.js";
import { securityRevocationService } from "../security/security-revocation.service.js";

export const sessionController = {
    async getSessions(req: Request, res: Response, next: NextFunction) {
        try {
            const currentToken = req.cookies?.session_token;
            const sessions = await sessionService.getUserSessions(req.user!.id, currentToken);

            res.json(sessions);
        } catch (err) {
            next(err);
        }
    },

    async revokeAllOtherSessions(req: Request, res: Response, next: NextFunction) {
        try {
            const currentToken = req.cookies?.session_token;

            await sessionService.revokeAllOtherSessions(req.user!.id, currentToken);
            await auditService.logSessionRevoked(req.user!.id, "others", req.ip, req.get("User-Agent"));

            res.json({ message: "All other sessions revoked successfully" });
        } catch (err) {
            next(err);
        }
    },

    async revokeSession(req: Request, res: Response, next: NextFunction) {
        try {
            const { sessionToken } = req.params;

            const session = await sessionService.getSession(sessionToken as string);

            if (!session) {
                throw new AppError(404, "session_not_found", "Session not found");
            }

            if (session.userId !== req.user!.id && !(await permissionService.isInternalAdmin(req.user!.id))) {
                throw new AppError(403, "forbidden", "Cannot revoke another user's session");
            }

            await sessionService.revokeSession(sessionToken as string);
            await auditService.logSessionRevoked(session.userId, "single", req.ip, req.get("User-Agent"), session.id);

            res.json({ message: "Session revoked sucessfully" });
        } catch (err) {
            next(err);
        }
    },

    // Finding SESSION-05 / Ticket SEC-051 — this is the platform's primary self-service "I think
    // I'm compromised" action; previously it only revoked UserSession rows, leaving a stolen
    // refresh token free to keep silently minting fresh access tokens via silent refresh,
    // entirely unaffected. Now uses the shared securityRevocationService primitive (also used by
    // SEC-024's password-change/reset cascade and SEC-049's admin suspend), which revokes
    // sessions AND refresh/access tokens together and logs one unified audit event — the
    // existing logSessionRevoked("all") call is kept alongside it since it's a distinct,
    // already-established event some tooling may already key off of.
    async revokeAllSessions(req: Request, res: Response, next: NextFunction) {
        try {
            await securityRevocationService.revokeAllForUser(
                req.user!.id,
                "revoke_all_sessions",
                req.ip,
                req.get("User-Agent")
            );
            await auditService.logSessionRevoked(req.user!.id, "all", req.ip, req.get("User-Agent"));

            res.json({ message: "All sessions revoked successfully" });
        } catch (err) {
            next(err);
        }
    },
};
