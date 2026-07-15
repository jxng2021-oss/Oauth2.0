import { Router } from "express";
import { applicationUsersController } from "./application-users.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireApplication } from "../middleware/application.middleware.js";

// Mounted at /applications/:id/users — mergeParams so req.params.id is visible here.
export const applicationUsersRoutes = Router({ mergeParams: true });

applicationUsersRoutes.use(authenticate, requireApplication);

applicationUsersRoutes.get("/", applicationUsersController.list);
applicationUsersRoutes.get("/:userId", applicationUsersController.getOne);
applicationUsersRoutes.post("/:userId/suspend", applicationUsersController.suspend);
applicationUsersRoutes.post("/:userId/unsuspend", applicationUsersController.unsuspend);
applicationUsersRoutes.delete("/:userId", applicationUsersController.remove);
applicationUsersRoutes.post("/:userId/roles/:roleId", applicationUsersController.assignRole);
applicationUsersRoutes.delete("/:userId/roles/:roleId", applicationUsersController.removeRole);
