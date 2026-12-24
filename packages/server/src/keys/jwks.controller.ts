import type { Request, Response, NextFunction } from "express";
import { keyService } from "./key.service.js";
import { keyRepository } from "./key.repository.js";
import { auditService } from "../audit/audit.service.js";
import { AppError } from "../middleware/error.middleware.js";
import { clientRepository } from "../clients/client.repository.js";

export const jwksController = {

    async getJwks(req: Request, res: Response, next: NextFunction) {

        try {
            const clientId = req.params.id as string;

            // Public/unauthenticated route — confirm the client actually exists before
            // lazily provisioning a key pair for an arbitrary id in the URL.
            const client = await clientRepository.findByClientId(clientId);
            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const jwks = await keyService.getJwks(clientId);
            res.setHeader("Cache-Control", "public, max-age=3600");
            res.json(jwks);
        } catch (err) {
            next(err);
        }
    },

    async rotateKeys(req: Request, res: Response, next: NextFunction) {

        try {
            const clientId = req.params.id as string;

            const newKey = await keyService.rotateKeys(clientId);
            await auditService.logSigningKeyRotated(clientId, newKey.kid, req.ip, req.get("User-Agent"));

            res.json({
                message: "Key rotated successfully",
                kid: newKey.kid,
                createdAt: newKey.createdAt,
            });
        } catch (err) {
            next(err);
        }
    },

    async listKeys(req: Request, res: Response, next: NextFunction) {

        try {
            const clientId = req.params.id as string;

            const keys = await keyService.listKeys(clientId);

            res.json({ keys });
        } catch (err) {
            next(err);
        }
    },

    async getHealth(req: Request, res: Response, next: NextFunction) {

        try {
            const clientId = req.params.id as string;

            const key = await keyService.getActiveKey(clientId);

            res.json({
                status: "ok",
                activeKid: key.kid,
                createdAt: key.createdAt,
                algorithm: key.algorithm,
            });
        } catch (err) {
            next(err);
        }
    },

    async getKeyStatus(req: Request, res: Response, next: NextFunction) {

        try {

            const { kid, id: clientId } = req.params;

            // Defense-in-depth: don't let one client probe another client's key by kid.
            // Compares against the internal OAuthClient row id (route param), not the
            // public clientId that keyService.getKeyByKid exposes. Checked before reading the
            // status, so an unknown kid and another client's kid get the same 404 (the status
            // lookup has its own, different not-found error, which revealed whether a kid exists).
            const key = await keyRepository.findByKid(kid as string);
            if (!key || key.oauthClientId !== clientId) {
                throw new AppError(404, "key_not_found", `No key found for kid ${kid}`);
            }

            const status = await keyService.getKeyStatus(kid as string);

            res.json(status);
        } catch (err) {
            next(err);
        }
    }
};
