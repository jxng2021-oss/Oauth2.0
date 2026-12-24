import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { userServices } from "../users/user.service.js";
import { emailService } from "../email/email.service.js";
import { sessionService } from "../session/session.service.js";
import { securityRevocationService } from "../security/security-revocation.service.js";
import type { Prisma, User } from "../generated/prisma/client.js";

export type UserStatusFilter = "active" | "suspended" | "locked" | "pending_verification";
export type UserRoleFilter =
    "DEVELOPER" | "SUPER_ADMIN" | "PLATFORM_ADMIN" | "SECURITY_ADMIN" | "SUPPORT_ADMIN" | "READ_ONLY_ADMIN";
export type DateRangeFilter = "today" | "7d" | "month" | "custom";
export type LastLoginFilter = "today" | "week" | "inactive30";

// Highest to lowest — a user holding multiple internal admin roles shows only the top one in
// the Users table (the filter still matches on ANY held role, not just this displayed one).
const ROLE_PRECEDENCE = [
    "SUPER_ADMIN",
    "PLATFORM_ADMIN",
    "SECURITY_ADMIN",
    "SUPPORT_ADMIN",
    "READ_ONLY_ADMIN",
] as const;

function startOfDay(d = new Date()): Date {
    const copy = new Date(d);
    copy.setHours(0, 0, 0, 0);
    return copy;
}

function daysAgo(days: number): Date {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function buildCreatedAtFilter(range?: DateRangeFilter, from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    if (range === "today") return { gte: startOfDay() };
    if (range === "7d") return { gte: daysAgo(7) };
    if (range === "month") return { gte: daysAgo(30) };
    if (range === "custom" && (from || to)) {
        return { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) };
    }
    return undefined;
}

export const internalAdminUsersService = {
    async list(params: {
        page: number;
        limit: number;
        search?: string;
        status?: UserStatusFilter;
        role?: UserRoleFilter;
        createdRange?: DateRangeFilter;
        createdFrom?: string;
        createdTo?: string;
        lastLoginRange?: LastLoginFilter;
    }) {
        const { page, limit, search, status, role, createdRange, createdFrom, createdTo, lastLoginRange } = params;

        const where: Prisma.UserWhereInput = {};
        const and: Prisma.UserWhereInput[] = [];

        if (search) {
            // UUID columns don't support `contains` — only match the id field when the search
            // string is a plausible full UUID (users copy-paste the whole id, not a fragment).
            const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search);

            and.push({
                OR: [
                    { email: { contains: search, mode: "insensitive" } },
                    { username: { contains: search, mode: "insensitive" } },
                    { givenName: { contains: search, mode: "insensitive" } },
                    { familyName: { contains: search, mode: "insensitive" } },
                    ...(looksLikeUuid ? [{ id: { equals: search } }] : []),
                    { workspaces: { some: { name: { contains: search, mode: "insensitive" } } } },
                    { applications: { some: { name: { contains: search, mode: "insensitive" } } } },
                ],
            });
        }

        // Status is two independent axes shown as one dropdown: account state
        // (active/suspended/locked) and email-verification state (pending_verification).
        if (status === "locked") {
            and.push({ lockedUntil: { gt: new Date() } });
        } else if (status === "suspended") {
            and.push({ isActive: false }, { OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] });
        } else if (status === "active") {
            and.push({ isActive: true }, { OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] });
        } else if (status === "pending_verification") {
            and.push({ emailVerified: false });
        }

        if (role === "DEVELOPER") {
            and.push({ adminRoles: { none: {} } });
        } else if (role) {
            and.push({ adminRoles: { some: { role: { name: role } } } });
        }

        const createdAtFilter = buildCreatedAtFilter(createdRange, createdFrom, createdTo);
        if (createdAtFilter) and.push({ createdAt: createdAtFilter });

        // Filtering by last login requires knowing each user's most recent LOGIN audit event —
        // not a column on User, so resolve matching ids from AuditLog first, then constrain the
        // main query by id. Fine at admin-tool scale; would want a materialized column at
        // larger volume.
        if (lastLoginRange) {
            const logins = await prisma.auditLog.groupBy({
                by: ["actorId"],
                where: { action: "LOGIN", actorId: { not: null } },
                _max: { createdAt: true },
            });

            if (lastLoginRange === "inactive30") {
                const cutoff = daysAgo(30);
                const activeIds = logins
                    .filter((l) => l._max.createdAt && l._max.createdAt >= cutoff)
                    .map((l) => l.actorId!);
                and.push({ id: { notIn: activeIds } });
            } else {
                const cutoff = lastLoginRange === "today" ? startOfDay() : daysAgo(7);
                const matchingIds = logins
                    .filter((l) => l._max.createdAt && l._max.createdAt >= cutoff)
                    .map((l) => l.actorId!);
                and.push({ id: { in: matchingIds } });
            }
        }

        if (and.length > 0) where.AND = and;

        const [rows, total] = await Promise.all([
            prisma.user.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                select: {
                    id: true,
                    email: true,
                    username: true,
                    givenName: true,
                    familyName: true,
                    isActive: true,
                    emailVerified: true,
                    lockedUntil: true,
                    createdAt: true,
                    adminRoles: { select: { role: { select: { name: true } } } },
                    _count: { select: { applications: true, workspaces: true } },
                },
            }),
            prisma.user.count({ where }),
        ]);

        const now = new Date();
        const userIds = rows.map((u) => u.id);

        const lastLogins =
            userIds.length > 0
                ? await prisma.auditLog.groupBy({
                      by: ["actorId"],
                      where: { action: "LOGIN", actorId: { in: userIds } },
                      _max: { createdAt: true },
                  })
                : [];

        const lastLoginByUser = new Map(lastLogins.map((l) => [l.actorId, l._max.createdAt]));

        const users = rows.map((u) => {
            const heldRoles = new Set(u.adminRoles.map((r) => r.role.name));
            const topRole = ROLE_PRECEDENCE.find((r) => heldRoles.has(r)) ?? "DEVELOPER";

            const computedStatus: UserStatusFilter =
                u.lockedUntil && u.lockedUntil > now ? "locked" : !u.isActive ? "suspended" : "active";

            return {
                id: u.id,
                name: [u.givenName, u.familyName].filter(Boolean).join(" ") || u.username || u.email,
                email: u.email,
                status: computedStatus,
                emailVerified: u.emailVerified,
                role: topRole,
                appsCount: u._count.applications,
                workspacesCount: u._count.workspaces,
                lastLoginAt: lastLoginByUser.get(u.id) ?? null,
                createdAt: u.createdAt,
            };
        });

        return { users, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },

    // Powers the User Details page's Overview/Security/Sessions/Applications/Workspace
    // Ownership tabs in one call.
    async getDetail(userId: string) {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                passkeys: { select: { id: true, name: true, createdAt: true, lastUsedAt: true } },
                applications: { select: { id: true, name: true, isActive: true, createdAt: true } },
                workspaces: { select: { id: true, name: true, slug: true, createdAt: true } },
                consents: {
                    where: { isActive: true },
                    include: { application: { select: { id: true, name: true } } },
                },
            },
        });

        if (!user) {
            throw new AppError(404, "user_not_found", "User not found");
        }

        const sessions = await sessionService.getUserSessions(userId);

        const { passwordHash, mfaSecret, ...safeUser } = user;

        return {
            overview: {
                id: user.id,
                name: user.givenName && user.familyName ? `${user.givenName} ${user.familyName}` : null,
                email: user.email,
                username: user.username,
                emailVerified: user.emailVerified,
                createdAt: user.createdAt,
                isActive: user.isActive,
            },
            security: {
                mfaEnabled: user.mfaEnabled,
                passkeys: user.passkeys,
                failedLoginAttempts: user.failedLoginAttempts,
                lockedUntil: user.lockedUntil,
            },
            sessions,
            applications: {
                owned: user.applications,
                consents: user.consents.map((c) => ({
                    applicationId: c.applicationId,
                    applicationName: c.application.name,
                    scopes: c.scopes,
                    grantedAt: c.createdAt,
                })),
            },
            workspaceOwnership: user.workspaces,
            raw: safeUser,
        };
    },

    // Finding SESSION-03 / Ticket SEC-049 — previously only flipped isActive:false; an operator
    // had to remember to separately invoke revokeSessions to actually cut off a suspended user's
    // existing access, a strong candidate for being missed during an actual incident (exactly
    // when this containment matters most, per the finding's own reasoning). Now uses the shared
    // securityRevocationService primitive (Finding SESSION-05, Ticket SEC-051), which also
    // revokes refresh/access tokens — closing the residual token-revocation gap this ticket's
    // own status note originally flagged as deliberately out of scope, once SEC-051 established
    // the shared primitive and explicitly suggested retrofitting this call site.
    async suspend(
        userId: string,
        ip?: string,
        userAgent?: string
    ): Promise<{ user: User; sessionsRevoked: number; refreshTokensRevoked: number; accessTokensBlacklisted: number }> {
        const user = await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
        const revoked = await securityRevocationService.revokeAllForUser(userId, "admin_suspend", ip, userAgent);
        return { user, ...revoked };
    },

    async unsuspend(userId: string) {
        return prisma.user.update({
            where: { id: userId },
            data: { isActive: true, failedLoginAttempts: 0, lockedUntil: null },
        });
    },

    async delete(userId: string) {
        // Soft delete, matching the existing account-lifecycle convention elsewhere in the app.
        return prisma.user.update({
            where: { id: userId },
            data: { isActive: false, email: `deleted_${Date.now()}_${userId}` },
        });
    },

    async forcePasswordReset(userId: string, ip?: string, userAgent?: string) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
        if (!user) throw new AppError(404, "user_not_found", "User not found");
        await userServices.requestPasswordReset(user.email, ip, userAgent);
    },

    async requireEmailVerification(userId: string) {
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) throw new AppError(404, "user_not_found", "User not found");

        await prisma.user.update({ where: { id: userId }, data: { emailVerified: false } });

        const rawToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

        await prisma.verificationToken.deleteMany({ where: { userId, used: false } });
        await prisma.verificationToken.create({
            data: { userId, token: tokenHash, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
        });

        await emailService.SendVerificationEmail(user.email, rawToken);
    },

    async revokeSessions(userId: string) {
        await sessionService.revokeAllUserSessions(userId);
    },
};
