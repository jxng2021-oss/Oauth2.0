import { Router } from "express";
import { clientUsersController } from "./client-users.controller";
import { authenticate } from "../middleware/auth.middleware";
import { requireClient } from "../middleware/client.middleware";

// Mounted at /clients/:id/users — mergeParams so req.params.id is visible here.
export const clientUsersRoutes = Router({ mergeParams: true });

clientUsersRoutes.use(authenticate, requireClient);

clientUsersRoutes.get("/", clientUsersController.list);
clientUsersRoutes.post("/:userId/suspend", clientUsersController.suspend);
clientUsersRoutes.post("/:userId/unsuspend", clientUsersController.unsuspend);
clientUsersRoutes.delete("/:userId", clientUsersController.remove);
