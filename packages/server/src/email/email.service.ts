import nodemailer, { TransportOptions } from "nodemailer"
import { env } from "../lib/env";

const transporter = nodemailer.createTransport({
    host: '127.0.0.1',
    port: 1025,
    secure: false, // EmailHog doesn't use SSL
    tls: {
        rejectUnauthorized: false
    }
} as TransportOptions);

export const emailService = {
    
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
            subject: 'Verify Your AuthCore Email Address',
            text,
            html,
        });

        console.log(`📧 Verification email sent to ${to}`);
    },

    async sendPasswordResetEmail(to : string, token: string): Promise<void> {
        
        const resetUrl = `${env.ACCOUNTS_URL}/auth/reset-password?token=${token}`;

        await transporter.sendMail({
            from: env.SMTP_FROM,
            to,
            subject: 'Reset Your AuthCore Password',
            html: `
                <h1>Reset Your Password</h1>
                <p>Click the link below to reset your password:</p>
                <a href="${resetUrl}">${resetUrl}</a>
                <p>This link expires in 1 hour.</p>
                <p>If you didn't request this, please ignore this email.</p>
            `,
        });
    }
}