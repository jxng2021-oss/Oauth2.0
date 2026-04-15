import { Router } from "express";
import { adminController } from "./admin.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";

export const adminRoutes = Router();

adminRoutes.use(authenticate);
adminRoutes.use(requireAdmin);

// Stats
adminRoutes.get("/stats", adminController.getSystemStats);

// User management
adminRoutes.get("/users", adminController.getAllUsers);
adminRoutes.get("/users/:id", adminController.getUserId);
adminRoutes.post("/users/:id/disable", adminController.disableUser);
adminRoutes.delete("/users/:id", adminController.deleteUser);

// Client management
adminRoutes.get("/clients", adminController.getAllClients);

// Key management
adminRoutes.post("/keys/rotate", adminController.rotateAllKeys);