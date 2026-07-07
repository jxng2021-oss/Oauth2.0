export const scopeService = {
    // Build userinfo claims based on approved scopes
    buildClaims(user, scope) {
        const scopes = scope.split(" ");
        const claims = { sub: user.id };
        if (scopes.includes("email")) {
            claims.email = user.email;
            claims.email_verified = user.emailVerified;
        }
        if (scopes.includes("profile")) {
            claims.name = user.givenName && user.familyName ? `${user.givenName} ${user.familyName}` : undefined;
            claims.given_name = user.givenName ?? undefined;
            claims.family_name = user.familyName ?? undefined;
            claims.picture = user.picture ?? undefined;
        }
        return claims;
    },
    // Check if requested scopes are within what client is allowed
    validateAgainstClient(requestedScope, clientAllowedScopes) {
        const requested = requestedScope.split(" ");
        const allowed = clientAllowedScopes.split(" ");
        const granted = requested.filter((s) => allowed.includes(s));
        if (granted.length === 0) {
            return "openid";
        }
        return granted.join(" ");
    },
};
