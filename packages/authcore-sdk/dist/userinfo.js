import { UnauthorizedError } from "./errors.js";
import { parseJsonResponse } from "./utils.js";
export async function getUserInfo(config, endpoints, accessToken) {
    const res = await config.fetch(endpoints.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    const body = await parseJsonResponse(res);
    if (!res.ok) {
        throw new UnauthorizedError(body?.message ?? `Failed to fetch user info: ${res.status} ${res.statusText}`);
    }
    return body;
}
//# sourceMappingURL=userinfo.js.map