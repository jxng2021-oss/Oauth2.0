import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";
import { adminAuditService } from "../src/admin-rbac/admin-audit.service.js";

// Backfills every legacy `User.role === "ADMIN"` account with an equivalent internal
// SUPER_ADMIN AdminUserRole grant, introduced by Ticket SEC-003
// (docs/security/SECURITY-REMEDIATION-BACKLOG.md, Finding TENANT-02).
//
// SUPER_ADMIN (not any narrower role) is used deliberately: the legacy role==="ADMIN" check
// granted an unconditional, un-scoped bypass everywhere it was used, so SUPER_ADMIN — the only
// role holding every permission in the catalog (see admin-rbac/permissions.catalog.ts) — is the
// only choice that guarantees zero access loss for migrated accounts. This is a data migration,
// not a policy change; narrowing any specific account down to a smaller role is a separate,
// deliberate decision an operator can make later via the /internal-admin/administrators UI.
//
// MUST run before (or immediately alongside) the deploy that removed the code-level
// role==="ADMIN" checks — see mfa.service.ts's sibling migrate-mfa-secrets.ts for the same
// "ship dual-path code first, backfill data, then this becomes safe" shape. In this migration
// there is no dual-path fallback in code (the legacy checks were deleted outright, since
// instructions.md explicitly bans them and there is no equivalent "read either format" option
// for an authorization bypass) — the risk of NOT running this promptly is that any previously-
// ADMIN account loses admin access entirely until this script runs, not that data is unreadable.
//
// Safe to run multiple times (idempotent — uses upsert, already-granted accounts are
// effectively skipped) and safe to run while the application is live.
//
// Usage: tsx scripts/migrate-admin-roles.ts

async function main() {
    const legacyAdmins = await prisma.user.findMany({
        where: { role: "ADMIN" },
        select: { id: true, email: true },
    });

    console.log(`Found ${legacyAdmins.length} user(s) with legacy role==="ADMIN".`);

    if (legacyAdmins.length === 0) {
        console.log("Nothing to do.");
        return;
    }

    const superAdminRole = await prisma.adminRole.findUnique({ where: { name: "SUPER_ADMIN" } });

    if (!superAdminRole) {
        console.error(
            "SUPER_ADMIN AdminRole not found — run `npm run prisma:seed` (or equivalent) first to seed the " +
                "admin-rbac catalog (admin-rbac/permissions.catalog.ts) before running this migration."
        );
        process.exitCode = 1;
        return;
    }

    let granted = 0;
    let alreadyGranted = 0;
    let failed = 0;

    for (const user of legacyAdmins) {
        try {
            const existing = await prisma.adminUserRole.findUnique({
                where: { userId_roleId: { userId: user.id, roleId: superAdminRole.id } },
            });

            if (existing) {
                alreadyGranted++;
                continue;
            }

            await prisma.adminUserRole.create({
                data: { userId: user.id, roleId: superAdminRole.id, assignedBy: null },
            });

            await adminAuditService.logAdminEvent({
                event: "ROLE_ASSIGNED",
                outcome: "SUCCESS",
                actorId: null, // system migration, not a human admin action
                targetUserId: user.id,
                targetResourceType: "ADMIN_ROLE",
                targetResourceId: superAdminRole.id,
                metadata: { reason: "SEC-003 migration of legacy User.role===ADMIN", email: user.email },
            });

            granted++;
        } catch (err) {
            failed++;
            console.error(`Failed to grant SUPER_ADMIN to user ${user.id} (${user.email}):`, err);
        }
    }

    console.log(`Done. Granted: ${granted}, already granted: ${alreadyGranted}, failed: ${failed}.`);

    if (failed > 0) {
        console.error(
            `${failed} user(s) FAILED to migrate — re-run this script to retry them (already-granted rows are safely skipped).`
        );
        process.exitCode = 1;
    }
}

main()
    .catch((err) => {
        console.error("Migration script crashed:", err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
