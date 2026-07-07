import { adminService } from "./admin.service";
import { AppError } from "../middleware/error.middleware";
import { auditService } from "../audit/audit.service";
export const adminController = {
    async getSystemStats(req, res, next) {
        try {
            const stats = await adminService.getSystemStats();
            res.json(stats);
        }
        catch (err) {
            next(err);
        }
    },
    async getAllUsers(req, res, next) {
        try {
            const { page = 1, limit = 20, search } = req.query;
            const users = await adminService.getAllUsers({
                page: Number(page),
                limit: Number(limit),
                search: search,
            });
            res.json(users);
        }
        catch (err) {
            next(err);
        }
    },
    async getUserId(req, res, next) {
        try {
            const user = await adminService.getUserById(req.params.id);
            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }
            res.json(user);
        }
        catch (err) {
            next(err);
        }
    },
    async disableUser(req, res, next) {
        try {
            const user = await adminService.disableUser(req.params.id);
            res.json({ message: "User disabled", user });
        }
        catch (err) {
            next(err);
        }
    },
    async deleteUser(req, res, next) {
        try {
            await adminService.deleteUser(req.params.id);
            res.json({ message: "User deleted" });
        }
        catch (err) {
            next(err);
        }
    },
    async getAllClients(req, res, next) {
        try {
            const clients = await adminService.getAllClients();
            res.json(clients);
        }
        catch (err) {
            next(err);
        }
    },
    async rotateAllKeys(req, res, next) {
        try {
            const rotated = await adminService.rotateAllKeys();
            for (const { clientId, kid } of rotated) {
                await auditService.logSigningKeyRotated(clientId, kid, req.ip, req.get("User-Agent"));
            }
            res.json({ message: "Keys rotated", rotated });
        }
        catch (err) {
            next(err);
        }
    },
};
