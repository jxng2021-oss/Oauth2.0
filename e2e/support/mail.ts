// Reads emails captured by Mailpit (the stack's SMTP server) through its REST API.
// Usage: const mark = await inbox(email); <action that sends an email>; const code = await waitForCode(email, mark);
// The mark is the set of message ids already present, so an earlier email (or clock skew between
// the containers and the test runner) can never be mistaken for the new one.
const MAILPIT = process.env.MAILPIT_URL ?? `http://localhost:${process.env.CI_MAILPIT_PORT ?? "8025"}`;

type Summary = { ID: string; Created: string };

async function list(to: string): Promise<Summary[]> {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    return ((await res.json()) as { messages?: Summary[] }).messages ?? [];
}

export async function inbox(to: string): Promise<Set<string>> {
    return new Set((await list(to)).map((m) => m.ID));
}

/** Waits for a new email to `to` (not in `mark`) and returns the 6-digit code in it. */
export async function waitForCode(to: string, mark: Set<string>, timeoutMs = 20_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const fresh = (await list(to))
            .filter((m) => !mark.has(m.ID))
            .sort((a, b) => b.Created.localeCompare(a.Created));
        if (fresh[0]) {
            const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${fresh[0].ID}`)).json()) as {
                Text: string;
                HTML: string;
            };
            const code = (msg.Text || msg.HTML.replace(/<[^>]+>/g, " ")).match(/\b(\d{6})\b/)?.[1];
            if (code) return code;
        }
        await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`No new code emailed to ${to} within ${timeoutMs}ms`);
}
