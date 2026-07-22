interface MetricData {
    totalRequests: number;
    totalErrors: number;
    averageResponseTime: number;
    activeUsers: number;
    tokensIssued: number;
    tokensRefreshed: number;
    failedLogins: number;
    clientsRegistered: number;
    // Finding OAUTH-13/ABUSE-01, Ticket SEC-015 — validates the negative-caching fix is actually
    // absorbing unknown-kid lookups (a high ratio of hits to misses means floods of random-kid
    // verification attempts are being served from Redis, not hitting Postgres) and informs
    // rate-limit tuning on the JWKS route.
    jwksUnknownKidCacheHits: number;
    jwksUnknownKidCacheMisses: number;
    // Finding AUTH-05, Ticket SEC-025 — a rising accountLockoutsDistributed rate relative to
    // accountLockoutsSingleSource is the signal this ticket's fix exists to surface: it means
    // the device/IP-consistency check is actually seeing (and now materially slowing down)
    // distributed lockout-DoS attempts, not just legitimate users forgetting their password.
    accountLockoutsSingleSource: number;
    accountLockoutsDistributed: number;
    // Finding RTOK-08, Ticket SEC-042 — validates the chosen 30-day absolute-lifetime value is
    // reasonable in practice: a low, steady rate suggests it's rarely the binding constraint for
    // legitimate sessions; a spike could indicate either the value is too aggressive for real
    // usage patterns, or a persistently-reused stolen token finally being cut off.
    refreshTokenAbsoluteCeilingHits: number;
    // Finding RTOK-14, Ticket SEC-043 — transition-period observability for the newly-enforced
    // restriction (public clients no longer receive refresh_token in the /oauth/token JSON body):
    // a nonzero/rising rate identifies affected public-client integrations that were relying on
    // this behavior, to be followed up on directly rather than discovered via silent breakage.
    publicClientRefreshTokenSuppressed: number;
    // Finding SESSION-04, Ticket SEC-050 — tracks the proportion of legacy (pre-hashing, raw-
    // value) vs. new (hashed) UserSession lookups during the transition window, so natural
    // expiry of legacy rows can be confirmed proceeding as expected before the raw-value
    // fallback lookup is ever removed.
    sessionTokenLookupsHashed: number;
    sessionTokenLookupsLegacy: number;
}

class MetricsService {

    private metrics: MetricData = {
        totalRequests: 0,
        totalErrors: 0,
        averageResponseTime: 0,
        activeUsers: 0,
        tokensIssued: 0,
        tokensRefreshed: 0,
        failedLogins: 0,
        clientsRegistered: 0,
        jwksUnknownKidCacheHits: 0,
        jwksUnknownKidCacheMisses: 0,
        accountLockoutsSingleSource: 0,
        accountLockoutsDistributed: 0,
        refreshTokenAbsoluteCeilingHits: 0,
        publicClientRefreshTokenSuppressed: 0,
        sessionTokenLookupsHashed: 0,
        sessionTokenLookupsLegacy: 0,
    };

    private responseTimes: number[] = [];
    private requestCounts: Map<string, number> = new Map(); // per endpoint
    private errorCounts: Map<string, number> = new Map(); // per error type

    incrementRequest(endpoint: string) {
        this.metrics.totalRequests++;
        this.requestCounts.set(endpoint, (this.requestCounts.get(endpoint) || 0) + 1);
    }

    incrementError(endpoint: string, errorType: string) {
        this.metrics.totalErrors++;
        this.errorCounts.set(errorType, (this.errorCounts.get(errorType) || 0) + 1);
    }

    recordResponseTime(duration: number) {
        this.responseTimes.push(duration);
        if (this.responseTimes.length > 1000) this.responseTimes.shift();

        const avg = this.responseTimes.reduce((a,b) => a + b, 0) / this.responseTimes.length;
        this.metrics.averageResponseTime = Math.round(avg);
    }

    incrementTokenIssued() {
        this.metrics.tokensIssued++;
    }

    incrementTokenRefreshed() {
        this.metrics.tokensRefreshed++;
    }

    incrementFailedLogin() {
        this.metrics.failedLogins++;
    }

    incrementClientRegistered() {
        this.metrics.clientsRegistered++;
    }

    incrementJwksUnknownKidCacheHit() {
        this.metrics.jwksUnknownKidCacheHits++;
    }

    incrementJwksUnknownKidCacheMiss() {
        this.metrics.jwksUnknownKidCacheMisses++;
    }

    incrementAccountLockout(pattern: "single-source" | "distributed") {
        if (pattern === "distributed") {
            this.metrics.accountLockoutsDistributed++;
        } else {
            this.metrics.accountLockoutsSingleSource++;
        }
    }

    incrementRefreshTokenAbsoluteCeilingHit() {
        this.metrics.refreshTokenAbsoluteCeilingHits++;
    }

    incrementPublicClientRefreshTokenSuppressed() {
        this.metrics.publicClientRefreshTokenSuppressed++;
    }

    incrementSessionTokenLookup(kind: "hashed" | "legacy") {
        if (kind === "legacy") {
            this.metrics.sessionTokenLookupsLegacy++;
        } else {
            this.metrics.sessionTokenLookupsHashed++;
        }
    }

    setActiveUsers(count: number) {
        this.metrics.activeUsers = count;
    }
    
    getMetrics(): MetricData {
        return { ...this.metrics };
    }
    
    getRequestCounts() {
        return Object.fromEntries(this.requestCounts);
    }
    
    getErrorCounts() {
        return Object.fromEntries(this.errorCounts);
    }

    reset() {

        this.metrics = {
            totalRequests: 0,
            totalErrors: 0,
            averageResponseTime: 0,
            activeUsers: 0,
            tokensIssued: 0,
            tokensRefreshed: 0,
            failedLogins: 0,
            clientsRegistered: 0,
            jwksUnknownKidCacheHits: 0,
            jwksUnknownKidCacheMisses: 0,
            accountLockoutsSingleSource: 0,
            accountLockoutsDistributed: 0,
            refreshTokenAbsoluteCeilingHits: 0,
            publicClientRefreshTokenSuppressed: 0,
            sessionTokenLookupsHashed: 0,
            sessionTokenLookupsLegacy: 0,
        };
        this.requestCounts.clear();
        this.errorCounts.clear();
        this.responseTimes = [];
    }
}

export const metricsService = new MetricsService();