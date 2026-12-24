import nodemailer, { TransportOptions } from "nodemailer";
import { env } from "../lib/env.js";
import { escapeHtml, forLog } from "../lib/sanitize.js";

// Port 465 is implicit TLS (secure: true); 587/25 (Gmail, most providers) negotiate TLS via
// STARTTLS after connecting in plaintext (secure: false) — nodemailer handles the upgrade.
const smtpTransporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    tls: {
        rejectUnauthorized: env.SMTP_TLS_REJECT_UNAUTHORIZED === "true",
    },
} as TransportOptions);

// EMAIL_MODE=console (dev only; env.ts refuses it in production): print the email to the
// server log instead of sending it, so flows like signup work without any mail server.
const consoleTransporter = {
    async sendMail(mail: { to: string; subject: string; text?: string; html?: string }) {
        // Fall back to the HTML with tags stripped (keeping link targets) so html-only emails,
        // like password reset, still show their link.
        const body =
            mail.text ??
            (mail.html ?? "")
                .replace(/<style[\s\S]*?<\/style>/gi, "")
                .replace(/<a [^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/gi, " $1 ")
                .replace(/<[^>]+>/g, " ")
                .replace(/\s+/g, " ")
                .trim();
        console.log(
            `\n📧 [EMAIL_MODE=console] email not sent\n   To:      ${forLog(mail.to)}\n   Subject: ${forLog(mail.subject)}\n   ${forLog(body, 5000)}\n`
        );
    },
};

const transporter = env.EMAIL_MODE === "console" ? consoleTransporter : smtpTransporter;

export const emailService = {
    // A one-off email an internal AuthCore administrator sends to a specific user (Admin app's
    // "Emails" page) — distinct from every other method here, which are triggered by the
    // system itself around a specific lifecycle event.
    async sendManualAdminEmail(to: string, subject: string, message: string): Promise<void> {
        await transporter.sendMail({
            from: env.SMTP_FROM,
            to,
            subject,
            // The admin's message is plain text: escape it, so markup in it can't change the email's HTML.
            html: `<p>${escapeHtml(message)}</p>`,
            text: message,
        });
    },

    async SendVerificationEmail(to: string, token: string): Promise<void> {
        const verificationUrl = `${env.ACCOUNTS_URL}/verify-email?token=${token}`;

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <style>
                    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
                    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
                    .header { background: #6366f1; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
                    .header h1 { color: white; margin: 0; }
                    .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
                    .button { display: inline-block; background: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
                    .footer { text-align: center; margin-top: 20px; font-size: 12px; color: #6b7280; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>AuthCore</h1>
                    </div>
                    <div class="content">
                        <h2>Verify Your Email Address</h2>
                        <p>Thank you for signing up! Please verify your email address to complete your registration.</p>
                        <div style="text-align: center;">
                            <a href="${verificationUrl}" class="button">Verify Email Address</a>
                        </div>
                        <p>Or copy and paste this link into your browser:</p>
                        <code style="word-break: break-all; background: #e5e7eb; padding: 8px; display: block; border-radius: 4px;">
                            ${verificationUrl}
                        </code>
                        <p>This link will expire in 1 hour.</p>
                        <p>If you didn't create an account with AuthCore, you can safely ignore this email.</p>
                    </div>
                    <div class="footer">
                        <p>&copy; ${new Date().getFullYear()} AuthCore. All rights reserved.</p>
                    </div>
                </div>
            </body>
            </html>
        `;

        const text = `Verify your email address by clicking this link: ${verificationUrl}\n\nThis link will expire in 1 hour.`;

        await transporter.sendMail({
            from: env.SMTP_FROM,
            to,
            subject: "Verify Your AuthCore Email Address",
            text,
            html,
        });

        console.log(`📧 Verification email sent to ${to}`);
    },

    // Sent during signup, before any account exists — the user must enter this code to
    // actually have their account created (see userServices.startSignup/verifySignupCode).
    async sendSignupVerificationCode(to: string, code: string): Promise<void> {
        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <style>
                    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
                    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
                    .header { background: #6366f1; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
                    .header h1 { color: white; margin: 0; }
                    .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; text-align: center; }
                    .code { display: inline-block; margin: 20px 0; padding: 16px 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #111827; }
                    .footer { text-align: center; margin-top: 20px; font-size: 12px; color: #6b7280; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>AuthCore</h1>
                    </div>
                    <div class="content">
                        <h2>Verify Your Email Address</h2>
                        <p>Enter this code to finish creating your account:</p>
                        <div class="code">${code}</div>
                        <p>This code will expire in 15 minutes.</p>
                        <p>If you didn't try to create an AuthCore account, you can safely ignore this email.</p>
                    </div>
                    <div class="footer">
                        <p>&copy; ${new Date().getFullYear()} AuthCore. All rights reserved.</p>
                    </div>
                </div>
            </body>
            </html>
        `;

        const text = `Your AuthCore verification code is ${code}. It expires in 15 minutes.`;

        await transporter.sendMail({
            from: env.SMTP_FROM,
            to,
            subject: "Your AuthCore verification code",
            text,
            html,
        });

        console.log(`📧 Signup verification code sent to ${forLog(to)}`);
    },

    // Gates a security-sensitive self-service action (enabling MFA, registering a passkey)
    // behind proof of inbox access — see security/security-verification.service.ts.
    async sendSecurityActionCode(to: string, code: string, actionLabel: string): Promise<void> {
        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <style>
                    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
                    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
                    .header { background: #6366f1; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
                    .header h1 { color: white; margin: 0; }
                    .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; text-align: center; }
                    .code { display: inline-block; margin: 20px 0; padding: 16px 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #111827; }
                    .footer { text-align: center; margin-top: 20px; font-size: 12px; color: #6b7280; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>AuthCore</h1>
                    </div>
                    <div class="content">
                        <h2>Confirm it's you</h2>
                        <p>Enter this code to continue ${actionLabel} on your account:</p>
                        <div class="code">${code}</div>
                        <p>This code will expire in 10 minutes.</p>
                        <p>If you didn't request this, you can safely ignore this email — your account is still secure.</p>
                    </div>
                    <div class="footer">
                        <p>&copy; ${new Date().getFullYear()} AuthCore. All rights reserved.</p>
                    </div>
                </div>
            </body>
            </html>
        `;

        const text = `Your AuthCore verification code is ${code}. It expires in 10 minutes. Use it to confirm ${actionLabel}.`;

        await transporter.sendMail({
            from: env.SMTP_FROM,
            to,
            subject: "Your AuthCore verification code",
            text,
            html,
        });

        console.log(`📧 Security action code sent to ${to}`);
    },

    async sendPasswordResetEmail(to: string, token: string): Promise<void> {
        const resetUrl = `${env.ACCOUNTS_URL}/auth/reset-password?token=${token}`;

        await transporter.sendMail({
            from: env.SMTP_FROM,
            to,
            subject: "Reset Your AuthCore Password",
            html: `
                <h1>Reset Your Password</h1>
                <p>Click the link below to reset your password:</p>
                <a href="${resetUrl}">${resetUrl}</a>
                <p>This link expires in 1 hour.</p>
                <p>If you didn't request this, please ignore this email.</p>
            `,
        });
    },
};
