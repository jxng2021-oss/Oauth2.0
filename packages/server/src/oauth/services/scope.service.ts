export interface UserClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  phone_number?: string;
  address?: string;
}

export const scopeService = {

    // Build userinfo claims based on approved scopes
    buildClaims(
        user: {
            id: string;
            email: string;
            emailVerified: boolean;
            givenName: string | null;
            familyName: string | null;
            picture: string | null;
        },
        scope: string
    ): UserClaims {

        const scopes = scope.split(" ");
        const claims: UserClaims = { sub: user.id };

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
    validateAgainstClient(
        requestedScope: string,
        clientAllowedScopes: string
    ): string {

        const requested = requestedScope.split(" ");
        const allowed = clientAllowedScopes.split(" ");
        const granted = requested.filter((s) => allowed.includes(s));

        if (granted.length === 0) {
            return "openid";
        }

        return granted.join(" ");
    },
};

