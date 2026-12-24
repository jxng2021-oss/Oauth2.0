import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";
import { redis } from "../src/lib/redis.js";
import { isEncryptedMfaSecret, packMfaSecret } from "../src/users/mfa.service.js";

// Backfills existing plaintext User.mfaSecret rows to the AES-256-GCM-encrypted format
// introduced by Ticket SEC-017 (docs/security/SECURITY-REMEDIATION-BACKLOG.md,
// docs/security/AUTHENTICATION-SESSION-REVIEW.md Finding MFA-01).
//
// Safe to run multiple times (idempotent — already-encrypted rows are skipped) and safe to run
// while the application is live: mfa.service.ts's unpackMfaSecret() already accepts both the
// legacy plaintext format and the new encrypted format, so a row being read mid-migration
// (whichever format it's currently in) verifies correctly either way. This script does NOT
// remove that dual-read support — that is a deliberate separate step, only appropriate once this
// script has been confirmed to have migrated 100% of rows in every environment (see the ticket's
// migration-requirements section and mfa.service.ts's comment above unpackMfaSecret).
//
// Usage: tsx scripts/migrate-mfa-secrets.ts
//   (not wired into package.json on purpose — run explicitly and deliberately, one environment
//   at a time, and re-run to confirm zero remaining legacy rows before removing the fallback.)

async function main() {
    const usersWithMfaSecret = await prisma.user.findMany({
        where: { mfaSecret: { not: null } },
        select: { id: true, mfaSecret: true },
    });

    const total = usersWithMfaSecret.length;
    const alreadyEncrypted = usersWithMfaSecret.filter((u) => isEncryptedMfaSecret(u.mfaSecret!));
    const legacy = usersWithMfaSecret.filter((u) => !isEncryptedMfaSecret(u.mfaSecret!));

    console.log(`Found ${total} user(s) with a non-null mfaSecret.`);
    console.log(`  Already encrypted: ${alreadyEncrypted.length}`);
    console.log(`  Legacy plaintext, to migrate: ${legacy.length}`);

    if (legacy.length === 0) {
        console.log("Nothing to do — every row is already encrypted.");
        return;
    }

    let migrated = 0;
    let failed = 0;

    for (const user of legacy) {
        try {
            const encrypted = packMfaSecret(user.mfaSecret!);

            await prisma.user.update({
                where: { id: user.id },
                data: { mfaSecret: encrypted },
            });

            migrated++;

            if (migrated % 100 === 0 || migrated === legacy.length) {
                const pct = ((migrated / legacy.length) * 100).toFixed(1);
                console.log(`Progress: ${migrated}/${legacy.length} (${pct}%)`);
            }
        } catch (err) {
            failed++;
            // Deliberately does not include the raw secret value in this log line.
            console.error(`Failed to migrate mfaSecret for user ${user.id}:`, err);
        }
    }

    console.log(`Done. Migrated ${migrated}/${legacy.length} legacy row(s).`);

    if (failed > 0) {
        console.error(
            `${failed} row(s) FAILED to migrate — re-run this script to retry them (already-migrated rows are safely skipped).`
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
        // mfa.service.ts imports the shared redis client at module scope for its TOTP-replay
        // cache (Ticket SEC-028); that open connection otherwise keeps the process alive
        // indefinitely after main() finishes, since ioredis holds the event loop open until
        // explicitly disconnected.
        redis.disconnect();
    });
