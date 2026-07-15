import { Request, Response, NextFunction } from "express";
import { healthService } from "./health.service.js";

export const healthController = {

    async check(req: Request, res: Response, next: NextFunction) {

        try {

            const status = await healthService.getHealthStatus();
            const isHealthy = status.database && status.redis && status.keys;

            res.status(isHealthy ? 200 : 503).json({
                status: isHealthy ? "healthy" : "unhealthy",
                ...status,
                uptime: process.uptime(),
                timestamp: new Date().toISOString(),
                version: process.env.npm_package_version || "1.0.0",
            });
        } catch (err) {
            next(err);
        }
    },

    async readiness(req: Request, res: Response, next: NextFunction) {

        try {

            const ready = await healthService.isReady();
            res.status(ready ? 200 : 503).json({ ready });
        } catch (err) {
            next(err);
        }
    },

    async liveness(req: Request, res: Response, next: NextFunction) {
        res.json({ status: "alive", timestamp: new Date().toISOString() });
    }
}