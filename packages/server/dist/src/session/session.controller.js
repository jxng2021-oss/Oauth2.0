import { sessionService } from "./session.service";
import { AppError } from "../middleware/error.middleware";
import { auditService } from "../audit/audit.service";
export const sessionController = {
    async getSessions(req, res, next) {
        try {
            const currentToken = req.cookies?.session_token;
            const sessions = await sessionService.getUserSessions(req.user.id, currentToken);
            res.json(sessions);
        }
        catch (err) {
            next(err);
        }
    },
    async revokeAllOtherSessions(req, res, next) {
        try {
            const currentToken = req.cookies?.session_token;
            await sessionService.revokeAllOtherSessions(req.user.id, currentToken);
            await auditService.logSessionRevoked(req.user.id, "others", req.ip, req.get("User-Agent"));
            res.json({ message: "All other sessions revoked successfully" });
        }
        catch (err) {
            next(err);
        }
    },
    async revokeSession(req, res, next) {
        try {
            const { sessionToken } = req.params;
            const session = await sessionService.getSession(sessionToken);
            if (!session) {
                throw new AppError(404, "session_not_found", "Session not found");
            }
            if (session.userId !== req.user.id && req.user.role !== "ADMIN") {
                throw new AppError(403, "forbidden", "Cannot revoke another user's session");
            }
            await sessionService.revokeSession(sessionToken);
            await auditService.logSessionRevoked(session.userId, "single", req.ip, req.get("User-Agent"), session.id);
            res.json({ message: "Session revoked sucessfully" });
        }
        catch (err) {
            next(err);
        }
    },
    async revokeAllSessions(req, res, next) {
        try {
            await sessionService.revokeAllUserSessions(req.user.id);
            await auditService.logSessionRevoked(req.user.id, "all", req.ip, req.get("User-Agent"));
            res.json({ message: "All sessions revoked successfully" });
        }
        catch (err) {
            next(err);
        }
    },
};
