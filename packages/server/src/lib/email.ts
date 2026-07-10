// Emails are treated as case-insensitive everywhere they're compared or stored, so
// "Bro@Gmail.com" and "bro@gmail.com" are always recognized as the same account — matters most
// for OAuth providers (which normalize to lowercase themselves) linking to a manually-typed
// password signup, or vice versa.
export function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
}
