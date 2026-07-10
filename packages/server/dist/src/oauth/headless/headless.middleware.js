import cors from "cors";
import { prisma } from "../../lib/prisma";
import { clientRepository } from "../../clients/client.repository";
import { AppError } from "../../middleware/error.middleware";
function originOf(url) {
    try {
        return new URL(url).origin;
    }
    catch {
        return null;
    }
}
// These are public endpoints (no dashboard session cookie, Bearer tokens instead) called
// directly from arbitrary third-party origins, so the static allowlist used elsewhere
// (ACCOUNTS_URL/CONSOLE_URL/OAUTH_URL) doesn't apply — instead, any origin that matches at
// least one *registered* redirect URI across all applications is allowed to attempt the
// preflight. Per-client tenant isolation is enforced separately in resolveHeadlessClient below,
// since knowing which specific client is calling isn't possible until the actual request (the
// X-AuthCore-Client-Id header value isn't visible during the OPTIONS preflight).
export const headlessCors = cors({
    origin: async (origin, callback) => {
        if (!origin) {
            // Non-browser callers (mobile apps, server-to-server, curl) have no Origin header.
            callback(null, true);
            return;
        }
        const redirectUris = await prisma.redirectUri.findMany({ select: { redirectUri: true } });
        const allowed = redirectUris.some((r) => originOf(r.redirectUri) === origin);
        callback(null, allowed);
    },
});
// Resolves which OAuthClient is calling from the X-AuthCore-Client-Id header, confirms it's
// active, and — defense in depth beyond the general CORS allowlist above — confirms the
// request's actual Origin is one of *that specific client's* registered redirect URIs, so
// application A's origin can never authenticate as application B just by supplying its
// client_id.
export async function resolveHeadlessClient(req, _res, next) {
    try {
        const publicClientId = req.header("X-AuthCore-Client-Id");
        if (!publicClientId) {
            throw new AppError(400, "missing_client", "X-AuthCore-Client-Id header is required");
        }
        const client = await clientRepository.findByPublicClientId(publicClientId);
        if (!client || !client.isActive) {
            throw new AppError(401, "invalid_client", "Client not found or inactive");
        }
        const origin = req.headers.origin;
        if (origin) {
            const registered = client.redirectUris.some((r) => originOf(r.redirectUri) === origin);
            if (!registered) {
                throw new AppError(403, "origin_not_allowed", "This origin is not registered for this application");
            }
        }
        req.headlessClient = client;
        next();
    }
    catch (err) {
        next(err);
    }
}
