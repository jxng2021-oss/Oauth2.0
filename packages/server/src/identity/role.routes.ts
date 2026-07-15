import { Router } from "express";
import { roleController } from "./role.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireApplication } from "../middleware/application.middleware.js";

// Mounted at /applications/:id/roles — mergeParams so req.params.id is visible here.
export const roleRoutes = Router({ mergeParams: true });

roleRoutes.use(authenticate, requireApplication);

roleRoutes.get("/", roleController.list);
roleRoutes.post("/", roleController.create);
roleRoutes.get("/:roleId", roleController.getOne);
roleRoutes.put("/:roleId", roleController.update);
roleRoutes.post("/:roleId/archive", roleController.archive);
roleRoutes.post("/:roleId/unarchive", roleController.unarchive);
roleRoutes.delete("/:roleId", roleController.remove);
roleRoutes.post("/:roleId/permissions/:permissionId", roleController.attachPermission);
roleRoutes.delete("/:roleId/permissions/:permissionId", roleController.detachPermission);
