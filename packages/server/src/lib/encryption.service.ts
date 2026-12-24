import crypto from "crypto";

const ENCRYPTION_KEY = process.env.KEY_ENCRYPTION_KEY;
const ALGORITHM = "aes-256-gcm";

if (!ENCRYPTION_KEY || Buffer.from(ENCRYPTION_KEY, "hex").length !== 32) {
    console.error("KEY_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)");
    process.exit(1);
}

export const encryptionService = {
    encrypt(text: string): { encrypted: string; iv: string; authTag: string } {
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv(ALGORITHM, Buffer.from(ENCRYPTION_KEY, "hex"), iv);

        let encrypted = cipher.update(text, "utf8", "hex");
        encrypted += cipher.final("hex");

        const authTag = cipher.getAuthTag();

        return {
            encrypted,
            iv: iv.toString("hex"),
            authTag: authTag.toString("hex"),
        };
    },

    decrypt(encryptedText: string, ivHex: string, authTagHex: string): string {
        // authTagLength pins the GCM tag to the full 16 bytes encrypt() produces; without it,
        // setAuthTag would also accept a truncated tag, weakening the integrity check.
        const decipher = crypto.createDecipheriv(
            ALGORITHM,
            Buffer.from(ENCRYPTION_KEY!, "hex"),
            Buffer.from(ivHex, "hex"),
            { authTagLength: 16 }
        );

        decipher.setAuthTag(Buffer.from(authTagHex, "hex"));

        let decrypted = decipher.update(encryptedText, "hex", "utf8");
        decrypted += decipher.final("utf8");

        return decrypted;
    },
};
