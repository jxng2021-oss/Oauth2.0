import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";
import { isEncryptedWebhookSecret, packWebhookSecret } from "../src/webhooks/webhooks.service.js";

// Backfills existing plaintext WebhookSubscription.secret rows to the AES-256-GCM-encrypted
// format introduced by Ticket SEC-018 (docs/security/SECURITY-REMEDIATION-BACKLOG.md,
// Finding CRYPTO-04). Identical shape to Ticket SEC-017's scripts/migrate-mfa-secrets.ts.
//
// Safe to run multiple times (idempotent — already-encrypted rows are skipped) and safe to run
// while the application is live: webhooks.service.ts's unpackWebhookSecret() already accepts
// both the legacy plaintext format and the new encrypted format, so a subscription being read
// mid-migration (whichever format it's currently in) signs outgoing webhook deliveries correctly
// either way. This script does NOT remove that dual-read support — that is a deliberate separate
// step, only appropriate once this script has been confirmed to have migrated 100% of rows in
// every environment (see the ticket's migration-requirements section and
// webhooks.service.ts's comment above unpackWebhookSecret).
//
// Usage: tsx scripts/migrate-webhook-secrets.ts
//   (not wired into package.json on purpose — run explicitly and deliberately, one environment
//   at a time, and re-run to confirm zero remaining legacy rows before removing the fallback.)

async function main() {
    const subscriptions = await prisma.webhookSubscription.findMany({
        select: { id: true, secret: true },
    });

    const total = subscriptions.length;
    const alreadyEncrypted = subscriptions.filter((s) => isEncryptedWebhookSecret(s.secret));
    const legacy = subscriptions.filter((s) => !isEncryptedWebhookSecret(s.secret));

    console.log(`Found ${total} webhook subscription(s).`);
    console.log(`  Already encrypted: ${alreadyEncrypted.length}`);
    console.log(`  Legacy plaintext, to migrate: ${legacy.length}`);

    if (legacy.length === 0) {
        console.log("Nothing to do — every row is already encrypted.");
        return;
    }

    let migrated = 0;
    let failed = 0;

    for (const subscription of legacy) {
        try {
            const encrypted = packWebhookSecret(subscription.secret);

            await prisma.webhookSubscription.update({
                where: { id: subscription.id },
                data: { secret: encrypted },
            });

            migrated++;

            if (migrated % 100 === 0 || migrated === legacy.length) {
                const pct = ((migrated / legacy.length) * 100).toFixed(1);
                console.log(`Progress: ${migrated}/${legacy.length} (${pct}%)`);
            }
        } catch (err) {
            failed++;
            // Deliberately does not include the raw secret value in this log line.
            console.error(`Failed to migrate secret for webhook subscription ${subscription.id}:`, err);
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
    });
