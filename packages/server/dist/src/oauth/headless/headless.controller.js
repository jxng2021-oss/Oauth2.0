import { z } from "zod";
import { AppError } from "../../middleware/error.middleware";
import { headlessService } from "./headless.service";
import { clientRepository } from "../../clients/client.repository";
const SOCIAL_PROVIDERS = ["google", "github"];
const loginSchema = z.object({ email: z.email(), password: z.string().min(1) });
const mfaVerifySchema = z.object({ userId: z.string().min(1), totpCode: z.string().length(6) });
const passkeyVerifySchema = z.object({ stateId: z.string().min(1), response: z.record(z.string(), z.unknown()) });
const signupStartSchema = z.object({
    email: z.email(),
    password: z.string().min(8),
    username: z.string().min(3).max(30),
    givenName: z.string().optional(),
    familyName: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
});
const signupVerifySchema = z.object({ email: z.email(), code: z.string().length(6) });
const magicLinkRequestSchema = z.object({ email: z.email(), redirectUri: z.string().url() });
const magicLinkVerifySchema = z.object({ token: z.string().min(1) });
const refreshSchema = z.object({ refreshToken: z.string().min(1) });
function parse(schema, body) {
    const result = schema.safeParse(body);
    if (!result.success) {
        throw new AppError(400, "validation_error", result.error.issues[0].message);
    }
    return result.data;
}
export const headlessController = {
    async login(req, res, next) {
        try {
            const body = parse(loginSchema, req.body);
            const result = await headlessService.login(req.headlessClient, body.email, body.password, req.ip, req.get("User-Agent"));
            res.json(result);
        }
        catch (err) {
            next(err);
        }
    },
    async verifyMfa(req, res, next) {
        try {
            const body = parse(mfaVerifySchema, req.body);
            const tokens = await headlessService.verifyMfa(body.userId, body.totpCode, req.ip, req.get("User-Agent"));
            res.json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
    async passkeyLoginOptions(req, res, next) {
        try {
            const result = await headlessService.passkeyLoginOptions();
            res.json(result);
        }
        catch (err) {
            next(err);
        }
    },
    async passkeyLoginVerify(req, res, next) {
        try {
            const body = parse(passkeyVerifySchema, req.body);
            const tokens = await headlessService.passkeyLoginVerify(req.headlessClient, body.stateId, body.response, req.ip, req.get("User-Agent"));
            res.json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
    async signupStart(req, res, next) {
        try {
            const body = parse(signupStartSchema, req.body);
            await headlessService.signupStart(body);
            res.status(200).json({ message: "Verification code sent" });
        }
        catch (err) {
            next(err);
        }
    },
    async signupVerify(req, res, next) {
        try {
            const body = parse(signupVerifySchema, req.body);
            const tokens = await headlessService.signupVerify(req.headlessClient, body.email, body.code, req.ip, req.get("User-Agent"));
            res.status(201).json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
    async magicLinkRequest(req, res, next) {
        try {
            const body = parse(magicLinkRequestSchema, req.body);
            await headlessService.magicLinkRequest(req.headlessClient, body.email, body.redirectUri);
            res.status(200).json({ message: "If an account exists, a sign-in link has been sent" });
        }
        catch (err) {
            next(err);
        }
    },
    async magicLinkVerify(req, res, next) {
        try {
            const body = parse(magicLinkVerifySchema, req.body);
            const tokens = await headlessService.magicLinkVerify(body.token, req.ip, req.get("User-Agent"));
            res.json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
    async refresh(req, res, next) {
        try {
            const body = parse(refreshSchema, req.body);
            const tokens = await headlessService.refresh(body.refreshToken);
            res.json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
    // A full-page browser navigation (like clicking any "Continue with Google" button), so the
    // client is identified via query params rather than the X-AuthCore-Client-Id header used by
    // the fetch-based endpoints above — a plain link/redirect can't set custom headers.
    async socialStart(req, res, next) {
        try {
            const provider = req.params.provider;
            if (!SOCIAL_PROVIDERS.includes(provider)) {
                throw new AppError(400, "invalid_provider", `Unsupported provider: ${provider}`);
            }
            const clientId = req.query.client_id;
            const redirectUri = req.query.redirect_uri;
            if (!clientId || !redirectUri) {
                throw new AppError(400, "invalid_request", "client_id and redirect_uri are required");
            }
            const client = await clientRepository.findByPublicClientId(clientId);
            if (!client || !client.isActive) {
                throw new AppError(401, "invalid_client", "Client not found or inactive");
            }
            const url = await headlessService.socialStart(provider, client, redirectUri);
            res.redirect(url);
        }
        catch (err) {
            next(err);
        }
    },
    async socialExchange(req, res, next) {
        try {
            const body = parse(z.object({ code: z.string().min(1) }), req.body);
            const tokens = await headlessService.socialExchange(body.code, req.ip, req.get("User-Agent"));
            res.json(tokens);
        }
        catch (err) {
            next(err);
        }
    },
};
