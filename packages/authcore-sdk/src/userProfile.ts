import type { AuthCore } from "./client.js";
import type { UserInfo } from "./types.js";

export interface UserProfile extends UserInfo {
    /** Present (and `true`) only when MFA is turned on for this client's application in the console. */
    mfaEnabled?: true;
    /** Present (and `true`) only when Passkeys are turned on for this client's application in the console. */
    passkeysEnabled?: true;
}

/**
 * Fetches the standard OIDC user info and merges in `mfaEnabled`/`passkeysEnabled` — each
 * included only when that feature is turned on for this client's application in the console
 * (per the discovery document's `mfa_enabled`/`passkeys_enabled` flags). Neither key is present
 * at all when the corresponding feature is off, rather than being sent as `false`.
 */
export async function userInfo(authcore: AuthCore, accessToken: string): Promise<UserProfile> {

    const [profile, endpoints] = await Promise.all([
        authcore.getUserInfo(accessToken),
        authcore.getDiscoveryDocument(),
    ]);

    return {
        ...profile,
        ...(endpoints.mfa_enabled === true && { mfaEnabled: true as const }),
        ...(endpoints.passkeys_enabled === true && { passkeysEnabled: true as const }),
    };
}
