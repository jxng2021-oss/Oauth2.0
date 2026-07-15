import { Request, Response, NextFunction } from "express";
import { sessionService } from "./session.service.js";

declare module "express" {
    interface Request {
        session?: {
            userId: string;
            sessionToken: string;
        };
    }
}

export const sessionMiddleware = async (req: Request, res: Response, next: NextFunction) => {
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