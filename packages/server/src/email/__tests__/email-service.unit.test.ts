import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit coverage for email.service.ts. nodemailer is mocked at the module boundary (no SMTP
 * server); each test loads a fresh copy of the module against a specific env so the
 * transport selection (SMTP vs EMAIL_MODE=console), TLS verification and auth wiring are
 * checked, along with the recipient/subject/link content of every message type.
 */

const { sendMail, createTransport } = vi.hoisted(() => {
    const sendMail = vi.fn();
    return { sendMail, createTransport: vi.fn(() => ({ sendMail })) };
});

vi.mock("nodemailer", () => ({ default: { createTransport } }));

const BASE_ENV = {
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: 587,
    SMTP_USER: "mailer",
    SMTP_PASS: "pw",
    SMTP_FROM: "noreply@authcore.test",
    SMTP_TLS_REJECT_UNAUTHORIZED: "true",
    EMAIL_MODE: "smtp",
    ACCOUNTS_URL: "https://accounts.example.com",
};

async function load(overrides: Record<string, unknown> = {}) {
    vi.resetModules();
    vi.doMock("../../lib/env.js", () => ({ env: { ...BASE_ENV, ...overrides } }));
    const mod = await import("../email.service.js");
    return mod.emailService;
}

describe("emailService", () => {
    let logSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        sendMail.mockReset();
        createTransport.mockClear();
        logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        logSpy.mockRestore();
        vi.doUnmock("../../lib/env.js");
    });

    describe("SMTP transport configuration", () => {
        it("uses STARTTLS (secure:false) on 587 with auth and certificate verification on", async () => {
            await load();
            expect(createTransport).toHaveBeenCalledWith({
                host: "smtp.example.com",
                port: 587,
                secure: false,
                auth: { user: "mailer", pass: "pw" },
                tls: { rejectUnauthorized: true },
            });
        });

        it("uses implicit TLS on 465, omits auth without a user, and honours TLS_REJECT_UNAUTHORIZED=false", async () => {
            await load({ SMTP_PORT: 465, SMTP_USER: "", SMTP_TLS_REJECT_UNAUTHORIZED: "false" });
            expect(createTransport).toHaveBeenCalledWith(
                expect.objectContaining({
                    port: 465,
                    secure: true,
                    auth: undefined,
                    tls: { rejectUnauthorized: false },
                })
            );
        });
    });

    describe("message content (SMTP mode)", () => {
        it("SendVerificationEmail links to /verify-email with the raw token", async () => {
            const svc = await load();
            await svc.SendVerificationEmail("a@b.co", "tok123");
            const mail = sendMail.mock.calls[0][0];
            expect(mail).toMatchObject({
                from: "noreply@authcore.test",
                to: "a@b.co",
                subject: "Verify Your AuthCore Email Address",
            });
            expect(mail.text).toContain("https://accounts.example.com/verify-email?token=tok123");
            expect(mail.html).toContain('href="https://accounts.example.com/verify-email?token=tok123"');
        });

        it("sendSignupVerificationCode includes the code in text and html", async () => {
            const svc = await load();
            await svc.sendSignupVerificationCode("a@b.co", "042917");
            const mail = sendMail.mock.calls[0][0];
            expect(mail.subject).toBe("Your AuthCore verification code");
            expect(mail.text).toBe("Your AuthCore verification code is 042917. It expires in 15 minutes.");
            expect(mail.html).toContain('<div class="code">042917</div>');
        });

        it("sendSecurityActionCode names the action being confirmed", async () => {
            const svc = await load();
            await svc.sendSecurityActionCode("a@b.co", "111222", "adding a passkey");
            const mail = sendMail.mock.calls[0][0];
            expect(mail.to).toBe("a@b.co");
            expect(mail.text).toContain("Use it to confirm adding a passkey.");
            expect(mail.html).toContain("continue adding a passkey on your account");
        });

        it("sendPasswordResetEmail links to /auth/reset-password with the token (html only)", async () => {
            const svc = await load();
            await svc.sendPasswordResetEmail("a@b.co", "rst");
            const mail = sendMail.mock.calls[0][0];
            expect(mail.subject).toBe("Reset Your AuthCore Password");
            expect(mail.text).toBeUndefined();
            expect(mail.html).toContain('href="https://accounts.example.com/auth/reset-password?token=rst"');
        });

        it("sendManualAdminEmail sends the admin's subject and message", async () => {
            const svc = await load();
            await svc.sendManualAdminEmail("a@b.co", "Hello", "Body text");
            expect(sendMail).toHaveBeenCalledWith({
                from: "noreply@authcore.test",
                to: "a@b.co",
                subject: "Hello",
                html: "<p>Body text</p>",
                text: "Body text",
            });
        });

        it("sendManualAdminEmail escapes markup in the message, so it can't change the email's HTML", async () => {
            const svc = await load();
            await svc.sendManualAdminEmail("a@b.co", "Hi", '<a href="https://evil.test">Click</a>');
            expect(sendMail).toHaveBeenCalledWith(
                expect.objectContaining({
                    html: "<p>&lt;a href=&quot;https://evil.test&quot;&gt;Click&lt;/a&gt;</p>",
                    text: '<a href="https://evil.test">Click</a>',
                })
            );
        });

        it("propagates an SMTP failure to the caller", async () => {
            const svc = await load();
            sendMail.mockRejectedValue(new Error("ECONNREFUSED"));
            await expect(svc.sendSignupVerificationCode("a@b.co", "000000")).rejects.toThrow("ECONNREFUSED");
        });
    });

    describe("EMAIL_MODE=console", () => {
        it("prints text emails to the log instead of sending them", async () => {
            const svc = await load({ EMAIL_MODE: "console" });
            await svc.sendSignupVerificationCode("dev@local", "123456");
            expect(sendMail).not.toHaveBeenCalled();
            const printed = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("\n");
            expect(printed).toContain("[EMAIL_MODE=console] email not sent");
            expect(printed).toContain("To:      dev@local");
            expect(printed).toContain("Your AuthCore verification code is 123456");
        });

        it("for html-only emails, strips markup but keeps the link target", async () => {
            const svc = await load({ EMAIL_MODE: "console" });
            await svc.sendPasswordResetEmail("dev@local", "tkn");
            const printed = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("\n");
            expect(printed).toContain("https://accounts.example.com/auth/reset-password?token=tkn");
            expect(printed).not.toContain("<a ");
            expect(printed).not.toContain("<h1>");
        });
    });
});
