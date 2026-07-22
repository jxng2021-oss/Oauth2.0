import { AppError } from "../../middleware/error.middleware.js";
;
;
export const tokenValidator = {
    validate(body) {
        const { grant_type } = body;
        if (!grant_type) {
            throw new AppError(400, "invalid_request", "grant_type is required");
        }
        if (grant_type === "authorization_code") {
            const { code, client_id, code_verifier, redirect_uri } = body;
            if (!code || !client_id || !code_verifier || !redirect_uri) {
                throw new AppError(400, "invalid_request", "code, client_id, code_verifier, and redirect_uri are required");
            }
            return {
                grant_type: "authorization_code",
                code: code,
                client_id: client_id,
                client_secret: body.client_secret,
                code_verifier: code_verifier,
                redirect_uri: redirect_uri,
            };
        }
        if (grant_type === "refresh_token") {
            const { refresh_token, client_id } = body;
            if (!refresh_token || !client_id) {
                throw new AppError(400, "invalid_request", "refresh_token and client_id are required");
            }
            return {
                grant_type: "refresh_token",
                refresh_token: refresh_token,
                client_id: client_id,
                client_secret: body.client_secret,
            };
        }
        throw new AppError(400, "unsupported_grant_type", `Unsupported grant_type: ${grant_type}`);
    },
};
