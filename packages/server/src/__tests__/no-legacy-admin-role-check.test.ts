import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

/**
 * Regression coverage for Finding TENANT-02 / Ticket SEC-003
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Acceptance criteria: "Zero code paths reference User.role==='ADMIN'." This walks every .ts
 * source file under src/ (excluding this test file itself and other test files, which
 * legitimately reference the pattern in mock request objects / assertions / comments) and fails
 * if any production source file still performs the legacy check.
 */

const SRC_ROOT = join(__dirname, "..");
const LEGACY_CHECK_PATTERN = /role\s*[!=]==?\s*["']ADMIN["']/;

function walk(dir: string, files: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
            if (entry === "__tests__" || entry === "generated" || entry === "node_modules") continue;
            walk(fullPath, files);
        } else if (entry.endsWith(".ts")) {
            files.push(fullPath);
        }
    }
    return files;
}

describe("No legacy User.role===\"ADMIN\" checks remain in production source (SEC-003 / TENANT-02)", () => {
    it("zero production .ts files under src/ reference the legacy role field for admin checks", () => {
        const offenders: string[] = [];

        for (const file of walk(SRC_ROOT)) {
            const content = readFileSync(file, "utf-8");
            const lines = content.split("\n");

            lines.forEach((line, idx) => {
                // Comments explaining the migration (e.g. "used to check role==='ADMIN'") are
                // expected and fine — only flag live code, not prose referencing the old pattern.
                const trimmed = line.trim();
                if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;

                if (LEGACY_CHECK_PATTERN.test(line)) {
                    offenders.push(`${relative(SRC_ROOT, file)}:${idx + 1}: ${trimmed}`);
                }
            });
        }

        expect(offenders).toEqual([]);
    });
});
