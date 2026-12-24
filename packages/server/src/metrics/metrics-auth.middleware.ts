import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { env } from "../lib/env.js";

/**
 * Guards GET /metrics/prometheus (Finding API-04). A Prometheus scraper cannot hold a browser
 * session, so it authenticates with a static bearer token instead:
 *
 *   scrape_configs:
 *     - job_name: authcore
 *       metrics_path: /metrics/prometheus
 *       authorization: { credentials_file: /etc/prometheus/authcore-metrics-token }
 *
 * METRICS_TOKEN unset = the endpoint does not exist (404), so nothing is exposed by default.
 */
export function requireMetricsToken(req: Request, res: Response, next: NextFunction) {
    const expected = env.METRICS_TOKEN;

    if (!expected) {
        res.status(404).json({ error: "not_found", message: "Not found" });
        return;
    }

    const header = req.get("Authorization") ?? "";
    const presented = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";

    // Compare SHA-256 digests: equal length for timingSafeEqual, and no early exit on length.
    const a = crypto.createHash("sha256").update(presented).digest();
    const b = crypto.createHash("sha256").update(expected).digest();

    if (!presented || !crypto.timingSafeEqual(a, b)) {
        res.set("WWW-Authenticate", 'Bearer realm="metrics"');
        res.status(401).json({ error: "unauthorized", message: "A valid metrics token is required" });
        return;
    }

    next();
}
