import crypto from "crypto";

export class PasswordValidator {
    private static readonly BANNED_WORDS = ["password", "welcome", "qwerty", "admin", "authcore", "123456"];
    private static readonly MIN_ENTROPY = 60; // 60+ bits is considered strong

    // Main entry point for validation
    async validate(password: string, userInputs: string[] = []) {
        // 1. Basic complexity & patterns (instant)
        const patterns = this.checkPatterns(password, userInputs);
        if (!patterns.isValid) return { isValid: false, reason: patterns.error };

        // 2,. Sequence check (instant)
        if (this.hasSequences(password)) {
            return {
                isValid: false,
                reason: "Password contains a predictable sequence or too many repeating characters.",
            };
        }

        // 3. Entropy check (instant)
        if (this.calculateEntropy(password) < PasswordValidator.MIN_ENTROPY) {
            return { isValid: false, reason: "Password is too simple. Try adding more variety or length." };
        }

        // 4. Breach check (Network call, only if everything else passes)
        const pwned = await this.checkPwned(password);
        if (pwned.isPwned) {
            return {
                isValid: false,
                reason: `This password appeared in ${pwned.count} data breaches. Choose something unique.`,
            };
        }

        return { isValid: true };
    }

    private checkPatterns(password: string, userInputs: string[]) {
        const minLength = 10;
        const lowerPass = password.toLowerCase();

        if (password.length < minLength) return { isValid: false, error: "Password must be at least 10 characters." };

        // Check user info and banned words
        const isBanned = PasswordValidator.BANNED_WORDS.some((word) => lowerPass.includes(word));
        const hasUserInfo = userInputs.some((input) => input && lowerPass.includes(input.toLowerCase()));

        if (isBanned || hasUserInfo)
            return { isValid: false, error: "Password contains too many common words or personal info" };

        return { isValid: true };
    }

    private hasSequences(password: string): boolean {
        // Identical repeats: "aaaa"
        if (/(.)\1{3,}/.test(password)) return true;

        // Keyboard/Alphabetical sequences: 'abc', '123'
        for (let i = 0; i < password.length - 2; i++) {
            const c1 = password.charCodeAt(i);
            const c2 = password.charCodeAt(i + 1);
            const c3 = password.charCodeAt(i + 2);
            if ((c2 === c1 + 1 && c3 === c2 + 1) || (c2 === c1 - 1 && c3 === c2 - 1)) return true;
        }

        return false;
    }

    private calculateEntropy(password: string): number {
        let poolSize = 0;

        if (/[a-z]/.test(password)) poolSize += 26;
        if (/[A-Z]/.test(password)) poolSize += 26;
        if (/[^A-Za-z0-9]/.test(password)) poolSize += 33;

        return password.length * Math.log2(poolSize);
    }

    private async checkPwned(password: string) {
        // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- HIBP's k-anonymity range API requires SHA-1; only a 5-character prefix leaves the server
        const hash = crypto.createHash("sha1").update(password).digest("hex").toUpperCase();
        const prefix = hash.slice(0, 5);
        const suffix = hash.slice(5);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);

        try {
            // Correct HIBP k-anonymity range API (Finding AUTH-02, Ticket SEC-023) — the
            // previous URL (`https://pwnedpassword.com${prefix}`) pointed at a nonexistent
            // host, so every call failed, was caught below, and silently returned
            // isPwned:false, meaning the breach check never actually ran.
            const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, { signal: controller.signal });

            if (!res.ok) {
                // Fail-open by design (a breach-check outage must never block signup/change/
                // reset outright), but this must be visible, not silent, per the ticket's own
                // observability requirement — a future regression here (HIBP API changes,
                // sustained outage, or a URL typo like the one this ticket fixes) would
                // otherwise silently degrade this control back to a no-op with no signal.
                console.error(`HIBP breach check failed: unexpected status ${res.status} ${res.statusText}`);
                return { isPwned: false, count: 0 };
            }

            const text = await res.text();
            const match = text.split("\n").find((line) => line.startsWith(suffix));
            return match ? { isPwned: true, count: parseInt(match.split(":")[1]) } : { isPwned: false, count: 0 };
        } catch (err) {
            console.error("HIBP breach check failed:", err instanceof Error ? err.message : err);
            return { isPwned: false, count: 0 };
        } finally {
            clearTimeout(timeout);
        }
    }
}

export const passwordValidator = new PasswordValidator();
