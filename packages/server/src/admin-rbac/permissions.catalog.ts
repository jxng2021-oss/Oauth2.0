import type { AdminPermissionCategory } from "../generated/prisma/client.js";

// Single source of truth for every internal-admin permission and the default system roles
// (instructions.md "Phase 1"). Used by the seed script to upsert AdminPermission/AdminRole rows,
// and can be used to validate a permission name exists before granting it.
//
// Beyond the literal permission list in instructions.md, a few names were added to cover
// features the spec's own sidebar/role descriptions call for but that weren't in its permission
// list: authcore.security.read (Security Events page), authcore.sessions.read/.revoke (Sessions
// page + per-user "Revoke Sessions" action), authcore.signing_keys.read (listing keys, distinct
// from rotating them), authcore.system.read (System Health page, distinct from .update for
// Settings), authcore.admins.read (viewing the Administrators page without being able to grant
// roles), and authcore.billing.read/.manage (SUPPORT_ADMIN is explicitly barred from "billing"
// in the spec, implying a billing permission exists).
export interface PermissionDef {
    name: string;
    description: string;
    category: AdminPermissionCategory;
}

export const ADMIN_PERMISSIONS: PermissionDef[] = [
    // USERS
    { name: "authcore.users.read", description: "View AuthCore user accounts", category: "USERS" },
    { name: "authcore.users.update", description: "Edit AuthCore user accounts", category: "USERS" },
    { name: "authcore.users.suspend", description: "Suspend/unsuspend AuthCore user accounts", category: "USERS" },
    { name: "authcore.users.delete", description: "Delete AuthCore user accounts", category: "USERS" },

    // WORKSPACES
    { name: "authcore.workspaces.read", description: "View developer workspaces", category: "WORKSPACES" },
    { name: "authcore.workspaces.update", description: "Edit developer workspaces", category: "WORKSPACES" },
    { name: "authcore.workspaces.delete", description: "Delete developer workspaces", category: "WORKSPACES" },

    // APPLICATIONS
    { name: "authcore.applications.read", description: "View developer applications", category: "APPLICATIONS" },
    {
        name: "authcore.applications.update",
        description: "Edit or disable/enable developer applications",
        category: "APPLICATIONS",
    },
    { name: "authcore.applications.delete", description: "Delete developer applications", category: "APPLICATIONS" },

    // OAUTH_CLIENTS
    { name: "authcore.oauth_clients.read", description: "View OAuth clients", category: "OAUTH_CLIENTS" },
    { name: "authcore.oauth_clients.update", description: "Edit OAuth clients", category: "OAUTH_CLIENTS" },
    { name: "authcore.oauth_clients.delete", description: "Delete OAuth clients", category: "OAUTH_CLIENTS" },

    // AUDIT_LOGS
    { name: "authcore.audit_logs.read", description: "View platform audit logs", category: "AUDIT_LOGS" },

    // SECURITY
    { name: "authcore.security.read", description: "View security events", category: "SECURITY" },
    { name: "authcore.sessions.read", description: "View active user sessions", category: "SECURITY" },
    { name: "authcore.sessions.revoke", description: "Revoke user sessions", category: "SECURITY" },

    // SIGNING_KEYS
    { name: "authcore.signing_keys.read", description: "View OAuth client signing keys", category: "SIGNING_KEYS" },
    { name: "authcore.signing_keys.rotate", description: "Rotate OAuth client signing keys", category: "SIGNING_KEYS" },
    // Deliberately separate from .rotate (Finding OAUTH-09, Ticket SEC-019): emergency
    // revocation is an immediate, no-grace-period, one-way action distinct from routine
    // rotation, and warrants its own narrower grant.
    {
        name: "authcore.signing_keys.revoke",
        description: "Emergency hard-revoke a specific OAuth client signing key ahead of its natural rotation schedule",
        category: "SIGNING_KEYS",
    },

    // API_KEYS
    { name: "authcore.api_keys.manage", description: "View and revoke API keys platform-wide", category: "API_KEYS" },

    // EMAIL
    { name: "authcore.email.send", description: "Send transactional/manual emails to users", category: "EMAIL" },

    // ANALYTICS
    { name: "authcore.analytics.read", description: "View platform analytics", category: "ANALYTICS" },

    // BILLING
    { name: "authcore.billing.read", description: "View billing information", category: "BILLING" },
    { name: "authcore.billing.manage", description: "Manage billing settings", category: "BILLING" },

    // SYSTEM
    { name: "authcore.system.read", description: "View system health", category: "SYSTEM" },
    { name: "authcore.system.update", description: "Modify platform system settings", category: "SYSTEM" },
    { name: "authcore.jobs.read", description: "View background jobs", category: "SYSTEM" },

    // ADMINS
    { name: "authcore.admins.read", description: "View internal administrators and roles", category: "ADMINS" },
    {
        name: "authcore.admins.manage",
        description: "Assign/remove admin roles and manage administrators",
        category: "ADMINS",
    },
];

export const ADMIN_PERMISSION_NAMES = new Set(ADMIN_PERMISSIONS.map((p) => p.name));

const ALL_PERMISSION_NAMES = ADMIN_PERMISSIONS.map((p) => p.name);

const READ_ONLY_PERMISSION_NAMES = ADMIN_PERMISSIONS.filter((p) => p.name.endsWith(".read")).map((p) => p.name);

export interface DefaultRoleDef {
    name: string;
    description: string;
    permissions: string[];
}

export const DEFAULT_ADMIN_ROLES: DefaultRoleDef[] = [
    {
        name: "SUPER_ADMIN",
        description: "Has every permission. Used only for platform owners.",
        permissions: ALL_PERMISSION_NAMES,
    },
    {
        name: "SECURITY_ADMIN",
        description: "Responsible for platform security.",
        permissions: [
            "authcore.users.read",
            "authcore.users.update",
            "authcore.users.suspend",
            "authcore.users.delete",
            "authcore.audit_logs.read",
            "authcore.security.read",
            "authcore.sessions.read",
            "authcore.sessions.revoke",
            "authcore.signing_keys.read",
            "authcore.signing_keys.rotate",
            "authcore.signing_keys.revoke",
        ],
    },
    {
        name: "SUPPORT_ADMIN",
        description:
            "Front-line support — cannot delete users, manage administrators, change billing, or modify system configuration.",
        permissions: [
            "authcore.users.read",
            "authcore.users.update",
            "authcore.users.suspend",
            "authcore.sessions.revoke",
            "authcore.email.send",
            "authcore.audit_logs.read",
        ],
    },
    {
        name: "PLATFORM_ADMIN",
        description: "Manages applications, OAuth clients, workspaces, system configuration, and platform analytics.",
        permissions: [
            "authcore.applications.read",
            "authcore.applications.update",
            "authcore.applications.delete",
            "authcore.oauth_clients.read",
            "authcore.oauth_clients.update",
            "authcore.oauth_clients.delete",
            "authcore.workspaces.read",
            "authcore.workspaces.update",
            "authcore.workspaces.delete",
            "authcore.system.read",
            "authcore.system.update",
            "authcore.analytics.read",
        ],
    },
    {
        name: "READ_ONLY_ADMIN",
        description: "Read-only access across the platform. Useful for auditors.",
        permissions: READ_ONLY_PERMISSION_NAMES,
    },
];
