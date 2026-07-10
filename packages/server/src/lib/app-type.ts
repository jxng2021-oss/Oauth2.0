import type { Request } from "express";

// Which first-party dashboard-style frontend a cookie-based session request came from —
// each gets its own access/refresh cookie pair so a browser can be signed into more than one
// at once (e.g. accounts + console, or console + admin).
export type AppType = "console" | "accounts" | "admin";

const ORIGIN_PORT_HINTS: Record<string, AppType> = {
    ":3001": "console",
    ":3003": "admin",
};

export function resolveAppType(req: Request): AppType {

    const header = req.headers["x-app-type"] as string | undefined;

    if (header === "console" || header === "accounts" || header === "admin") {
        return header;
    }

    const origin = (req.headers.origin as string) || "";

    for (const [portHint, appType] of Object.entries(ORIGIN_PORT_HINTS)) {
        if (origin.includes(portHint)) return appType;
    }

    return "accounts";
}

export function appCookieNames(appType: AppType): { accessTokenName: string; refreshTokenName: string } {
    return {
        accessTokenName: `${appType}_access_token`,
        refreshTokenName: `${appType}_refresh_token`,
    };
}
