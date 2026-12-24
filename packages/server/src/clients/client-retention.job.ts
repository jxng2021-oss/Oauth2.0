import { applicationRepository } from "../applications/application.repository.js";
import { CLIENT_RETENTION_DAYS } from "./client.constants.js";

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // once a day

async function purgeExpiredApplications(): Promise<void> {
    try {
        const cutoff = new Date(Date.now() - CLIENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
        const purged = await applicationRepository.purgeDeactivatedBefore(cutoff);

        if (purged.length > 0) {
            console.log(
                `Client retention job: purged ${purged.length} application(s) past the ${CLIENT_RETENTION_DAYS}-day retention window`
            );
        }
    } catch (err) {
        console.error("Client retention job failed:", err);
    }
}

// Deactivated applications are kept around for CLIENT_RETENTION_DAYS so an owner can
// reactivate them (see applicationController.activate); this sweeps out any past that window.
// Retention is Application-level only — an individually deleted OAuthClient (Danger Zone on
// the client detail page) is immediate, no grace period, see clientRepository.deleteOne.
export function startClientRetentionJob(): void {
    void purgeExpiredApplications();
    setInterval(purgeExpiredApplications, CHECK_INTERVAL_MS);
}
