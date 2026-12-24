import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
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

    // A request body that failed a schema.parse() is the caller's mistake, not a server fault:
    // answer 400 with the first issue, the same shape controllers using safeParse produce.
    if (err instanceof ZodError) {
        const issue = err.issues[0];
        res.status(400).json({
            error: "validation_error",
            message: issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "Invalid request",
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
