export interface ActivityLogEntry {
    id: string;
    action: string;
    status: string;
    ip: string | null;
    createdAt: string;
    metadata: Record<string, unknown> | null;
    client: { id: string; name: string } | null;
}

// Only account-level events a non-technical user would recognize.
// Anything OAuth/token/developer-related (token refresh, auth codes, MFA
// verification steps, client/webhook/key management, etc.) is deliberately
// left out of this map and therefore filtered out of the activity feed.
const FRIENDLY_LABELS: Record<string, (log: ActivityLogEntry) => string> = {
    LOGIN: () => "Signed in",
    FAILED_LOGIN: () => "Failed sign-in attempt",
    PASSWORD_CHANGED: () => "Password changed",
    PASSWORD_RESET_COMPLETED: () => "Password reset",
    MFA_ENABLED: () => "Two-factor authentication turned on",
    MFA_DISABLED: () => "Two-factor authentication turned off",
    CONSENT_GRANTED: (log) =>
        log.client && log.client.name !== "system" ? `Connected ${log.client.name}` : "Connected a new app",
    CONSENT_REVOKED: (log) =>
        log.client && log.client.name !== "system" ? `Disconnected ${log.client.name}` : "Disconnected an app",
    CONSENT_SUSPENDED: (log) =>
        log.client && log.client.name !== "system"
            ? `Access suspended for ${log.client.name}`
            : "Access suspended for an app",
    CONSENT_UNSUSPENDED: (log) =>
        log.client && log.client.name !== "system"
            ? `Access restored for ${log.client.name}`
            : "Access restored for an app",
    CONSENT_DELETED: (log) =>
        log.client && log.client.name !== "system"
            ? `Access removed for ${log.client.name}`
            : "Access removed for an app",
    ACCOUNT_LOCKED: () => "Account temporarily locked after failed sign-in attempts",
    ACCOUNT_UNLOCKED: () => "Account unlocked",
    TOKEN_REUSE_DETECTED: () => "Suspicious activity detected — you were signed out everywhere",
    SESSION_REVOKED: (log) => {
        switch (log.metadata?.scope) {
            case "single":
                return "Signed out of a device";
            case "others":
                return "Signed out of all other devices";
            case "all":
                return "Signed out of all devices";
            default:
                return "Signed out";
        }
    },
};

// Routine self-logout is excluded on purpose - it happens too often to be
// worth surfacing, unlike the other (deliberate, security-relevant) ways a
// session can be revoked.
function isNoiseSessionRevocation(log: ActivityLogEntry): boolean {
    return log.action === "SESSION_REVOKED" && log.metadata?.scope === "logout";
}

export function isUserFacingActivity(log: ActivityLogEntry): boolean {
    return log.action in FRIENDLY_LABELS && !isNoiseSessionRevocation(log);
}

export function describeActivity(log: ActivityLogEntry): string {
    return FRIENDLY_LABELS[log.action]?.(log) ?? log.action;
}

export function filterUserFacingActivity(logs: ActivityLogEntry[]): ActivityLogEntry[] {
    return logs.filter(isUserFacingActivity);
}
