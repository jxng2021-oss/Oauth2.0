export function stripTrailingSlash(url) {
    return url.endsWith("/") ? url.slice(0, -1) : url;
}
export function base64UrlEncode(input) {
    return input
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}
export async function parseJsonResponse(res) {
    const text = await res.text();
    try {
        return text ? JSON.parse(text) : {};
    }
    catch {
        return { raw: text };
    }
}
//# sourceMappingURL=utils.js.map