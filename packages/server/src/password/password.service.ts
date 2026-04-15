import crypto from "crypto"

export class PasswordValidator {

    private static readonly BANNED_WORDS = ['password', 'welcome', 'qwerty', 'admin', 'authcore', '123456'];
    private static readonly MIN_ENTROPY = 60; // 60+ bits is considered strong

    // Main entry point for validation
    async validate(password: string, userInputs: string[] = []) {

        // 1. Basic complexity & patterns (instant)
        const patterns = this.checkPatterns(password, userInputs);
        if (!patterns.isValid) return { isValid: false, reason: patterns.error };

        // 2,. Sequence check (instant)
        if (this.hasSequences(password)) {
            return { isValid: false, reason: 'Password contains a predictable sequence or too many repeating characters.' };
        }

        // 3. Entropy check (instant)
        if (this.calculateEntropy(password) < PasswordValidator.MIN_ENTROPY) {
            return { isValid: false, reason: "Password is too simple. Try adding more variety or length." };
        }

        // 4. Breach check (Network call, only if everything else passes)
        const pwned = await this.checkPwned(password);
        if (pwned.isPwned) {
            return { isValid: false, reason: `This password appeared in ${pwned.count} data breaches. Choose something unique.` };
        }

        return { isValid: true };
    }

    private checkPatterns(password: string, userInputs: string[]) {

        const minLength = 10;
        const lowerPass = password.toLowerCase();

        if (password.length < minLength) return { isValid: false, error: "Password must be at least 10 characters." };

        // Check user info and banned words
        const isBanned = PasswordValidator.BANNED_WORDS.some(word => lowerPass.includes(word));
        const hasUserInfo = userInputs.some(input => input && lowerPass.includes(input.toLowerCase()));

        if (isBanned || hasUserInfo) return { isValid: false, error: "Password contains too many common words or personal info" };

        return { isValid: true }
    }

    private hasSequences(password: string): boolean {
        
        // Identical repeats: "aaaa"
        if (/(.)\1{3,}/.test(password)) return true;

        // Keyboard/Alphabetical sequences: 'abc', '123'
        for (let i = 0; i < password.length - 2; i++) {
            const c1 = password.charCodeAt(i);
            const c2 = password.charCodeAt(i + 1);
            const c3 = password.charCodeAt(i + 2);
            if ((c2 === c1 + 1 && c3 === c2 + 1) || (c2 === c1 - 1 && c3 === c2 -1)) return true;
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

        const hash = crypto.createHash("sha1").update(password).digest('hex').toUpperCase();
        const prefix = hash.slice(0, 5);
        const suffix = hash.slice(5);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);

        try {

            const res = await fetch(`https://pwnedpassword.com${prefix}`, { signal: controller.signal });
            if (!res.ok) return { isPwned: false, count: 0 };

            const text = await res.text();
            const match = text.split("\n").find(line => line.startsWith(suffix));
            return match ? { isPwned: true, count: parseInt(match.split(":")[1]) } : { isPwned: false, count: 0 };
        } catch (err) {
            return { isPwned: false, count: 0 };
        } finally {
            clearTimeout(timeout);
        }
    }
}

export const passwordValidator = new PasswordValidator();