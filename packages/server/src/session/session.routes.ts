import { Router } from "express";
import { sessionController } from "./session.controller";
import { authenticate } from "../middleware/auth.middleware";

export const sessionRoutes = Router();

sessionRoutes.use(authenticate);

sessionRoutes.get("/", sessionController.getSessions);
sessionRoutes.delete("/others", sessionController.revokeAllOtherSessions);
sessionRoutes.delete("/revoke-all-sessions", sessionController.revokeAllSessions);
sessionRoutes.delete("/:sessionToken", sessionController.revokeSession);