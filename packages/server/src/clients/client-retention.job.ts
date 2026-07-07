import { clientRepository } from "./client.repository";
import { CLIENT_RETENTION_DAYS } from "./client.constants";

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // once a day

async function purgeExpiredClients(): Promise<void> {
    try {
        const cutoff = new Date(Date.now() - CLIENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
        const purged = await clientRepository.purgeDeactivatedBefore(cutoff);

        if (purged.length > 0) {
            console.log(`Client retention job: purged ${purged.length} client(s) past the ${CLIENT_RETENTION_DAYS}-day retention window`);
        }
    } catch (err) {
        console.error("Client retention job failed:", err);
    }
}

// Deactivated clients are kept around for CLIENT_RETENTION_DAYS so an owner can reactivate
// them (see clientController.activate); this sweeps out any that are past that window.
export function startClientRetentionJob(): void {
    void purgeExpiredClients();
    setInterval(purgeExpiredClients, CHECK_INTERVAL_MS);
}
