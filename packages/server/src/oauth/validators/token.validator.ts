import { AppError } from "../../middleware/error.middleware.js";

export interface AuthCodeGrantParams {
    grant_type: "authorization_code";
    code: string;
    client_id: string;
    client_secret?: string;
    code_verifier?: string;
    redirect_uri: string;
};

export interface RefreshTokenGrantParams {
    grant_type: "refresh_token";
    refresh_token: string;
    client_id: string;
    client_secret?: string;
};

export type TokenGrantParams = AuthCodeGrantParams | RefreshTokenGrantParams;

export const tokenValidator = {

    validate(body: Record<string, unknown>): TokenGrantParams {

        const { grant_type } = body;

        if (!grant_type) {
            throw new AppError(400, "invalid_request", "grant_type is required");
        }

        if (grant_type === "authorization_code") {
            
            const { code, client_id, code_verifier, redirect_uri } = body;

            // code_verifier is checked against the stored code (authorization-code.service.ts):
            // required whenever the code was issued with a code_challenge.
            if (!code || !client_id || !redirect_uri) {
                throw new AppError(400, "invalid_request", "code, client_id and redirect_uri are required");
            }

            return {
                grant_type: "authorization_code",
                code: code as string,
                client_id: client_id as string,
                client_secret: body.client_secret as string | undefined,
                code_verifier: (code_verifier as string | undefined) || undefined,
                redirect_uri: redirect_uri as string,
            };
        }

        if (grant_type === "refresh_token") {

            const { refresh_token, client_id } = body;

            if (!refresh_token || !client_id) {
                throw new AppError(400, "invalid_request", "refresh_token and client_id are required");
            }

            return {
                grant_type: "refresh_token",
                refresh_token: refresh_token as string,
                client_id: client_id as string,
                client_secret: body.client_secret as string | undefined,
            };
        }

        throw new AppError(400, "unsupported_grant_type", `Unsupported grant_type: ${grant_type}`);
    },
};