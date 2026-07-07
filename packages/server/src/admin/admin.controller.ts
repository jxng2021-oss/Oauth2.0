import { Request, Response, NextFunction } from "express";
import { adminService } from "./admin.service";
import { AppError } from "../middleware/error.middleware";
import { auditService } from "../audit/audit.service";

export const adminController = {

    async getSystemStats(req: Request, res: Response, next: NextFunction) {

        try {

            const stats = await adminService.getSystemStats();
            res.json(stats);
        } catch (err) {
            next(err);
        }
    },

    async getAllUsers(req: Request, res: Response, next: NextFunction) {

        try {

            const { page = 1, limit = 20, search } = req.query;

            const users = await adminService.getAllUsers({
                page: Number(page),
                limit: Number(limit),
                search: search as string,
            });
            res.json(users);
        } catch (err) {
            next(err);
        }
    },

    async getUserId(req: Request, res: Response, next: NextFunction) {

        try {

            const user = await adminService.getUserById(req.params.id as string);

            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }

            res.json(user);
        } catch (err) {
            next(err);
        }
    },

    async disableUser(req: Request, res: Response, next: NextFunction) {

        try {

            const user = await adminService.disableUser(req.params.id as string);
            res.json({ message: "User disabled", user });
        } catch (err) {
            next(err);
        }
    },

    async deleteUser(req: Request, res: Response, next: NextFunction) {

        try {

            await adminService.deleteUser(req.params.id as string);
            res.json({ message: "User deleted" }); 
        } catch (err) {
            next(err);
        }
    },

    async getAllClients(req: Request, res: Response, next: NextFunction) {

        try {

            const clients = await adminService.getAllClients();
            res.json(clients);
        } catch (err) {
            next(err);
        } 
    },

    async rotateAllKeys(req: Request, res: Response, next: NextFunction) {

        try {
            const rotated = await adminService.rotateAllKeys();
            for (const { clientId, kid } of rotated) {
                await auditService.logSigningKeyRotated(clientId, kid, req.ip, req.get("User-Agent"));
            }
            res.json({ message: "Keys rotated", rotated });
        } catch (err) {
            next(err);
        }
    },
};