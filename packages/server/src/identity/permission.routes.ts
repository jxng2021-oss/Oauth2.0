import { Router } from "express";
import { permissionController } from "./permission.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireApplication } from "../middleware/application.middleware.js";

// Mounted at /applications/:id/permissions — mergeParams so req.params.id is visible here.
export const permissionRoutes = Router({ mergeParams: true });

permissionRoutes.use(authenticate, requireApplication);

permissionRoutes.get("/", permissionController.list);
permissionRoutes.post("/", permissionController.create);
permissionRoutes.get("/:permissionId", permissionController.getOne);
permissionRoutes.put("/:permissionId", permissionController.update);
permissionRoutes.delete("/:permissionId", permissionController.remove);
