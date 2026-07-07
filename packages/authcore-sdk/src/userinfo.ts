import { UnauthorizedError } from "./errors.js";
import { parseJsonResponse } from "./utils.js";
import type { DiscoveryDocument, ResolvedConfig, UserInfo } from "./types.js";

export async function getUserInfo(
    config: ResolvedConfig,
    endpoints: DiscoveryDocument,
    accessToken: string
): Promise<UserInfo> {

    const res = await config.fetch(endpoints.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });

    const body = await parseJsonResponse(res);

    if (!res.ok) {
        throw new UnauthorizedError(
            (body?.message as string) ?? `Failed to fetch user info: ${res.status} ${res.statusText}`
        );
    }

    return body as UserInfo;
}
