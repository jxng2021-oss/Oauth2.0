import { Request, Response, NextFunction } from "express";
import { sessionService } from "./session.service";
import { AppError } from "../middleware/error.middleware";

export const sessionController = {

    async getSessions(req: Request, res: Response, next: NextFunction) {

        try {

            const sessions = await sessionService.getUserSessions(req.user!.id);

            // Dont send the session token itself 
            const safeSessions = sessions.map(({ sessionToken, ...session }) => session);

            res.json(safeSessions);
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

            if (session.userId !== req.user!.id && req.user!.role !== "ADMIN") {
                throw new AppError(403, "forbidden", "Cannot revoke another user's session");
            }

            await sessionService.revokeSession(sessionToken as string);

            res.json({ message: "Session revoked sucessfully" });
        } catch (err) {
            next(err);
        } 
    },

    async revokeAllSessions(req: Request, res: Response, next: NextFunction) {

        try {

            await sessionService.revokeAllUserSessions(req.user!.id);

            res.json({ message: "All sessions revoked successfully" });
        } catch (err) {
            next(err);
        }
    },
};