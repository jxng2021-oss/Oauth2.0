import { Router } from "express";
import { groupController } from "./group.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireApplication } from "../middleware/application.middleware.js";

// Mounted at /applications/:id/groups — mergeParams so req.params.id is visible here.
export const groupRoutes = Router({ mergeParams: true });

groupRoutes.use(authenticate, requireApplication);

groupRoutes.get("/", groupController.list);
groupRoutes.post("/", groupController.create);
groupRoutes.get("/:groupId", groupController.getOne);
groupRoutes.put("/:groupId", groupController.update);
groupRoutes.post("/:groupId/archive", groupController.archive);
groupRoutes.post("/:groupId/unarchive", groupController.unarchive);
groupRoutes.delete("/:groupId", groupController.remove);
groupRoutes.post("/:groupId/members/:userId", groupController.addMember);
groupRoutes.delete("/:groupId/members/:userId", groupController.removeMember);
groupRoutes.post("/:groupId/roles/:roleId", groupController.addRole);
groupRoutes.delete("/:groupId/roles/:roleId", groupController.removeRole);
