import { metricsService } from "./metrics.service.js";
export const metricsMiddleware = (req, res, next) => {
    const start = Date.now();
    // Track request count 
    metricsService.incrementRequest(req.path);
    // Track response time
    res.on("finish", () => {
        const duration = Date.now() - start;
        metricsService.recordResponseTime(duration);
        // Track errors
        if (res.statusCode >= 400) {
            metricsService.incrementError(req.path, res.statusCode.toString());
        }
    });
    next();
};
