interface MetricData {
    totalRequests: number;
    totalErrors: number;
    averageResponseTime: number;
    activeUsers: number;
    tokensIssued: number;
    tokensRefreshed: number;
    failedLogins: number;
    clientsRegistered: number;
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
        };
        this.requestCounts.clear();
        this.errorCounts.clear();
        this.responseTimes = [];
    }
}

export const metricsService = new MetricsService();