import { Router } from "express";
import { permissionController } from "./permission.controller";
import { authenticate } from "../middleware/auth.middleware";
import { requireApplication } from "../middleware/application.middleware";

// Mounted at /applications/:id/permissions — mergeParams so req.params.id is visible here.
export const permissionRoutes = Router({ mergeParams: true });

permissionRoutes.use(authenticate, requireApplication);

permissionRoutes.get("/", permissionController.list);
permissionRoutes.post("/", permissionController.create);
permissionRoutes.get("/:permissionId", permissionController.getOne);
permissionRoutes.put("/:permissionId", permissionController.update);
permissionRoutes.delete("/:permissionId", permissionController.remove);
