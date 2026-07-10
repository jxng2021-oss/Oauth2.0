const ORIGIN_PORT_HINTS = {
    ":3001": "console",
    ":3003": "admin",
};
export function resolveAppType(req) {
    const header = req.headers["x-app-type"];
    if (header === "console" || header === "accounts" || header === "admin") {
        return header;
    }
    const origin = req.headers.origin || "";
    for (const [portHint, appType] of Object.entries(ORIGIN_PORT_HINTS)) {
        if (origin.includes(portHint))
            return appType;
    }
    return "accounts";
}
export function appCookieNames(appType) {
    return {
        accessTokenName: `${appType}_access_token`,
        refreshTokenName: `${appType}_refresh_token`,
    };
}
