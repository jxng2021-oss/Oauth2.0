export type WebhookEvent = 
    | "user.created"
    | "user.updated"
    | "user.deleted"
    | "user.login"
    | "user.logout"
    | "token.issued"
    | "token.revoked"
    | "token.refreshed"
    | "consent.granted"
    | "consent.revoked"
    | "consent.suspended"
    | "consent.unsuspended"
    | "consent.deleted"
    | "session.revoked"
    | "application.created"
    | "application.updated"
    | "application.deleted";

export interface WebhookPayload {
    id: string;
    event: WebhookEvent;
    timestamp: string;
    data: Record<string, unknown>;
}