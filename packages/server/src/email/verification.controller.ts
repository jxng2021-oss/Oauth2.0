import { Request, Response, NextFunction } from "express";
import crypto from "crypto"
import { prisma } from "../lib/prisma.js";
import { emailService } from "./email.service.js";
import { userRepository } from "../users/user.repository.js";
import { AppError } from "../middleware/error.middleware.js";

export const verficationController = {

    // Request email verification
    async sendVerification(req: Request, res: Response, next: NextFunction) {

        try {

            const userId = req.user!.id;

            const user = await userRepository.findById(userId);

            if (!user) {
                throw new AppError(404, 'user_not_found', 'User not found');
            }

            if (user.emailVerified) {
                throw new AppError(400, 'already_verified', 'Email already verified');
            }

            // Generate verification token 
            const rawToken = crypto.randomBytes(32).toString('hex');
            const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

            // Delete any existing unused tokens for this user
            await prisma.verificationToken.deleteMany({
                where: { userId, used: false },
            });

            // Create new token
            await prisma.verificationToken.create({
                data: {
                    userId,
                    token: tokenHash,
                    expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
                },
            });

            // Send email
            await emailService.SendVerificationEmail(user.email, rawToken);

            res.json({ message: 'Verification email sent' });
        } catch (err) {
            next(err);
        }
    },

    // Verify email with token
    async verifyEmail(req: Request, res: Response, next: NextFunction) {

        try {

            const { token } = req.query as { token: string };
            
            if (!token) {
                throw new AppError(400, 'invalid_request', 'Verification token required');
            }

            const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
            
            const verificationToken = await prisma.verificationToken.findUnique({
                where: { token: tokenHash },
                include: { user: true },
            });
            
            if (!verificationToken) {
                throw new AppError(400, 'invalid_token', 'Invalid or expired verification token');
            }
            
            if (verificationToken.used) {
                throw new AppError(400, 'token_used', 'This token has already been used');
            }
            
            if (verificationToken.expiresAt < new Date()) {
                throw new AppError(400, 'token_expired', 'Verification token has expired');
            }

            // Mark token as used and verify user
            await prisma.$transaction([
                prisma.verificationToken.update({
                    where: { id: verificationToken.id },
                    data: { used: true },
                }),
                prisma.user.update({
                    where: { id: verificationToken.userId },
                    data: { emailVerified: true },
                }),
            ]);
            
            // ✅ Just return success - no redirect
            res.json({ 
                success: true, 
                message: 'Email verified successfully! You can now log in.'
            });
        } catch (err) {
            next(err);
        }
    }
}