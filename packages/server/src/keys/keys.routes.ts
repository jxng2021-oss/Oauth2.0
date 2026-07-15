import { Router } from "express";
import { jwksController } from "./jwks.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireClient } from "../middleware/client.middleware.js";
import { rateLimitByIp } from "../middleware/rate-limit.middleware.js";

// Mounted at /clients/:id/keys — mergeParams so req.params.id is visible here.
export const keyRoutes = Router({ mergeParams: true });

// Public - fetched by relying parties to verify this application's JWT signatures
keyRoutes.get("/.well-known/jwks.json", jwksController.getJwks);

// Owner (or admin) - list all keys for this application (kid, status, timing only)
keyRoutes.get("/", authenticate, requireClient, jwksController.listKeys);

// Owner (or admin) - health check
keyRoutes.get("/health", authenticate, requireClient, jwksController.getHealth);

// Owner (or admin) - self-service key rotation for this application
keyRoutes.post("/rotate", rateLimitByIp("sensitive"), authenticate, requireClient, jwksController.rotateKeys);

// Owner (or admin) - key status
keyRoutes.get("/:kid/status", authenticate, requireClient, jwksController.getKeyStatus);
