class MetricsService {
    metrics = {
        totalRequests: 0,
        totalErrors: 0,
        averageResponseTime: 0,
        activeUsers: 0,
        tokensIssued: 0,
        tokensRefreshed: 0,
        failedLogins: 0,
        clientsRegistered: 0,
    };
    responseTimes = [];
    requestCounts = new Map(); // per endpoint
    errorCounts = new Map(); // per error type
    incrementRequest(endpoint) {
        this.metrics.totalRequests++;
        this.requestCounts.set(endpoint, (this.requestCounts.get(endpoint) || 0) + 1);
    }
    incrementError(endpoint, errorType) {
        this.metrics.totalErrors++;
        this.errorCounts.set(errorType, (this.errorCounts.get(errorType) || 0) + 1);
    }
    recordResponseTime(duration) {
        this.responseTimes.push(duration);
        if (this.responseTimes.length > 1000)
            this.responseTimes.shift();
        const avg = this.responseTimes.reduce((a, b) => a + b, 0) / this.responseTimes.length;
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
    setActiveUsers(count) {
        this.metrics.activeUsers = count;
    }
    getMetrics() {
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
        };
        this.requestCounts.clear();
        this.errorCounts.clear();
        this.responseTimes = [];
    }
}
export const metricsService = new MetricsService();
