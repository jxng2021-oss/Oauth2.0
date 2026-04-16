import { Router } from "express";
import { jwksController } from "./jwks.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";
import { rateLimitByIp } from "../middleware/rate-limit.middleware";

export const keyRoutes = Router();

// Public - fetched by clients to verify JWT signatures
keyRoutes.get("/.well-known/jwks.json", jwksController.getJwks);

// Public - health check
keyRoutes.get("/health", jwksController.getHealth);

// Admin Only - rotate keys
keyRoutes.post("/rotate", rateLimitByIp("sensitive"), authenticate, requireAdmin, jwksController.rotateKeys);

// Get key status
keyRoutes.get("/:kid/status", authenticate, requireAdmin, jwksController.getKeyStatus);