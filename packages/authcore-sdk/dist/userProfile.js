/**
 * Fetches the standard OIDC user info and merges in `mfaEnabled`/`passkeysEnabled` — each
 * included only when that feature is turned on for this client's application in the console
 * (per the discovery document's `mfa_enabled`/`passkeys_enabled` flags). Neither key is present
 * at all when the corresponding feature is off, rather than being sent as `false`.
 */
export async function userInfo(authcore, accessToken) {
    const [profile, endpoints] = await Promise.all([
        authcore.getUserInfo(accessToken),
        authcore.getDiscoveryDocument(),
    ]);
    return {
        ...profile,
        ...(endpoints.mfa_enabled === true && { mfaEnabled: true }),
        ...(endpoints.passkeys_enabled === true && { passkeysEnabled: true }),
    };
}
//# sourceMappingURL=userProfile.js.map