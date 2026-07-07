import type { AuthCore } from "./client.js";
import type { IdTokenClaims, UserInfo } from "./types.js";
export interface AuthCoreStrategyOptions {
    redirectUri?: string;
    scope?: string;
}
export type VerifyDone = (err: unknown, user?: unknown, info?: unknown) => void;
export type VerifyCallback = (accessToken: string, refreshToken: string | undefined, idTokenClaims: IdTokenClaims | undefined, userInfo: UserInfo, done: VerifyDone) => void;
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
export declare class AuthCoreStrategy {
    name: string;
    private readonly authcore;
    private readonly redirectUri?;
    private readonly scope?;
    private readonly verify;
    constructor(authcore: AuthCore, options: AuthCoreStrategyOptions, verify: VerifyCallback);
    authenticate(this: AuthCoreStrategy & PassportContext, req: RequestLike): void;
    private handleCallback;
}
export {};
//# sourceMappingURL=passport.d.ts.map