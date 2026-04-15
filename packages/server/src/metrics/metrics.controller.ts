import { Request, Response, NextFunction } from "express";
import { metricsService } from "./metrics.service";
import { prisma } from "../lib/prisma";

export const metricsController = {

    async getMetrics(req: Request, res: Response, next: NextFunction) {

        try {

            const metrics = metricsService.getMetrics();
            const requestCounts = metricsService.getRequestCounts();
            const errorCounts = metricsService.getErrorCounts();

            res.json({
                ...metrics,
                requestCounts,
                errorCounts,
            });
        } catch (err) {
            next(err);
        }
    },

    async getPrometheusMetrics(req: Request, res: Response, next: NextFunction) {

        try {

            const metrics = metricsService.getMetrics();

            const prometheusFormat = [
                `# HELP http_requests_total Total number of HTTP requests`,
                `# TYPE http_requests_total counter`,
                `http_requests_total ${metrics.totalRequests}`,
                ``,
                `# HELP http_errors_total Total number of HTTP errors`,
                `# TYPE http_errors_total counter`,
                `http_errors_total ${metrics.totalErrors}`,
                ``,
                `# HELP http_request_duration_ms Average request duration in milliseconds`,
                `# TYPE http_request_duration_ms gauge`,
                `http_request_duration_ms ${metrics.averageResponseTime}`,
                ``,
                `# HELP active_users Current active users`,
                `# TYPE active_users gauge`,
                `active_users ${metrics.activeUsers}`,
                ``,
                `# HELP tokens_issued_total Total tokens issued`,
                `# TYPE tokens_issued_total counter`,
                `tokens_issued_total ${metrics.tokensIssued}`,
                ``,
                `# HELP tokens_refreshed_total Total tokens refreshed`,
                `# TYPE tokens_refreshed_total counter`,
                `tokens_refreshed_total ${metrics.tokensRefreshed}`,
            ].join("\n");

            res.set("Content-Type", "text/plain");
            res.send(prometheusFormat);
        } catch (err) {
            next(err);
        } 
    },
};