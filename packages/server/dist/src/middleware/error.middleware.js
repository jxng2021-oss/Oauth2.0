import { env } from "../lib/env.js";
export class AppError extends Error {
    statusCode;
    code;
    constructor(statusCode, code, message) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.name = "AppError";
    }
}
export function errorMiddleware(err, _req, res, _next) {
    if (err instanceof AppError) {
        res.status(err.statusCode).json({
            error: err.code,
            message: err.message,
        });
        return;
    }
    if (err instanceof Error) {
        console.error(err);
        res.status(500).json({
            error: "internal_server_error",
            message: env.NODE_ENV === "development" ? err.message : "Something went wrong",
        });
        return;
    }
    res.status(500).json({
        error: "internal_server_error",
        message: "Something went wrong",
    });
}
