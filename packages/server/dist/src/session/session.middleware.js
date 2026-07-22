import { sessionService } from "./session.service.js";
export const sessionMiddleware = async (req, res, next) => {
    const sessionToken = req.cookies?.session_token;
    if (sessionToken) {
        const { userId, isValid } = await sessionService.validateSession(sessionToken);
        if (isValid && userId) {
            // Attach session info to request for optional use
            req.session = { userId, sessionToken };
        }
    }
    next();
};
