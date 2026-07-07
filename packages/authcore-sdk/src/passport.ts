import type { AuthCore } from "./client.js";
import type { IdTokenClaims, UserInfo } from "./types.js";

export interface AuthCoreStrategyOptions {
    redirectUri?: string;
    scope?: string;
}

export type VerifyDone = (err: unknown, user?: unknown, info?: unknown) => void;

export type VerifyCallback = (
    accessToken: string,
    refreshToken: string | undefined,
    idTokenClaims: IdTokenClaims | undefined,
    userInfo: UserInfo,
    done: VerifyDone
) => void;

interface PassportContext {
    success(user: unknown, info?: unknown): void;
    fail(challenge?: unknown, status?: number): void;
    redirect(url: string): void;
    error(err: unknown): void;
}

interface RequestLike {
    query: Record<string, unknown>;
    session?: Record<string, unknown>;
}

/**
 * Passport strategy for AuthCore. Implements Passport's duck-typed strategy
 * contract directly (a `name` and an `authenticate(req, options)` method) so
 * that using it does not require installing `passport` or `passport-strategy`
 * unless the consuming app already uses Passport.
 */
export class AuthCoreStrategy {

    name = "authcore";

    private readonly authcore: AuthCore;
    private readonly redirectUri?: string;
    private readonly scope?: string;
    private readonly verify: VerifyCallback;

    constructor(authcore: AuthCore, options: AuthCoreStrategyOptions, verify: VerifyCallback) {
        this.authcore = authcore;
        this.redirectUri = options.redirectUri;
        this.scope = options.scope;
        this.verify = verify;
    }

    authenticate(this: AuthCoreStrategy & PassportContext, req: RequestLike): void {

        const query = req.query ?? {};

        if (query.error) {
            this.fail({ message: (query.error_description as string) ?? (query.error as string) }, 400);
            return;
        }

        if (typeof query.code === "string") {
            this.handleCallback(req, query.code, query.state as string | undefined);
            return;
        }

        this.authcore
            .getAuthorizationUrl({ redirectUri: this.redirectUri, scope: this.scope })
            .then((result) => {
                if (req.session) {
                    req.session.authcore = {
                        state: result.state,
                        nonce: result.nonce,
                        codeVerifier: result.codeVerifier,
                    };
                }
                this.redirect(result.url);
            })
            .catch((err) => this.error(err));
    }

    private handleCallback(
        this: AuthCoreStrategy & PassportContext,
        req: RequestLike,
        code: string,
        state: string | undefined
    ): void {

        const session = req.session?.authcore as
            | { state: string; nonce: string; codeVerifier: string }
            | undefined;

        if (!session) {
            this.fail({ message: "Missing OAuth session state — did the flow start via authenticate()?" }, 400);
            return;
        }

        if (session.state !== state) {
            this.fail({ message: "State parameter mismatch" }, 403);
            return;
        }

        this.authcore
            .exchangeCodeForTokens({ code, codeVerifier: session.codeVerifier, redirectUri: this.redirectUri })
            .then(async (tokens) => {

                const idTokenClaims = tokens.idToken
                    ? await this.authcore.verifyIdToken(tokens.idToken, { nonce: session.nonce })
                    : undefined;

                const userInfo = await this.authcore.getUserInfo(tokens.accessToken);

                if (req.session) delete req.session.authcore;

                const done: VerifyDone = (err, user, info) => {
                    if (err) return this.error(err);
                    if (!user) return this.fail(info, 401);
                    this.success(user, info);
                };

                this.verify(tokens.accessToken, tokens.refreshToken, idTokenClaims, userInfo, done);
            })
            .catch((err) => this.error(err));
    }
}
