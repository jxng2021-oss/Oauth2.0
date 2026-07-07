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
    | "client.created"
    | "client.updated"
    | "client.deleted";

export interface WebhookPayload {
    id: string;
    event: WebhookEvent;
    timestamp: string;
    data: Record<string, unknown>;
}