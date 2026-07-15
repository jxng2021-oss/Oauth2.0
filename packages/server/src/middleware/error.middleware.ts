import type { Request, Response, NextFunction } from "express";
import { env } from "../lib/env.js";

export class AppError extends Error {

    constructor(
        public statusCode: number,
        public code: string,
        message: string,
    ) {
        super(message);
        this.name = "AppError";
    }
}

export function errorMiddleware(
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
): void {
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
        return
    }

    res.status(500).json({
        error: "internal_server_error",
        message: "Something went wrong",
    });
}
