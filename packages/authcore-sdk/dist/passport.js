/**
 * Passport strategy for AuthCore. Implements Passport's duck-typed strategy
 * contract directly (a `name` and an `authenticate(req, options)` method) so
 * that using it does not require installing `passport` or `passport-strategy`
 * unless the consuming app already uses Passport.
 */
export class AuthCoreStrategy {
    name = "authcore";
    authcore;
    redirectUri;
    scope;
    verify;
    constructor(authcore, options, verify) {
        this.authcore = authcore;
        this.redirectUri = options.redirectUri;
        this.scope = options.scope;
        this.verify = verify;
    }
    authenticate(req) {
        const query = req.query ?? {};
        if (query.error) {
            this.fail({ message: query.error_description ?? query.error }, 400);
            return;
        }
        if (typeof query.code === "string") {
            this.handleCallback(req, query.code, query.state);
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
    handleCallback(req, code, state) {
        const session = req.session?.authcore;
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
            if (req.session)
                delete req.session.authcore;
            const done = (err, user, info) => {
                if (err)
                    return this.error(err);
                if (!user)
                    return this.fail(info, 401);
                this.success(user, info);
            };
            this.verify(tokens.accessToken, tokens.refreshToken, idTokenClaims, userInfo, done);
        })
            .catch((err) => this.error(err));
    }
}
//# sourceMappingURL=passport.js.map