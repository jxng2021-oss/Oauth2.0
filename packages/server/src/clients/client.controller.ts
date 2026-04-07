import type { Request, Response, NextFunction } from "express"
import { clientService } from "./client.service"
import { clientRepository } from "./client.repository"
import { AppError } from "../middleware/error.middleware"
import { z } from "zod"

const registerClientSchema = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    logoUri: z.string().url().optional(),
    websiteUri: z.string().url().optional(),
    clientType: z.enum(["PUBLIC", "CONFIDENTIAL"]),
    allowedScopes: z.string().min(1),
    redirectUris: z.array(z.string()).min(1),
});

const updateClientSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    logoUri: z.string().url().optional(),
    websiteUri: z.string().url().optional(),
    allowedScopes: z.string().optional(),
    redirectUris: z.array(z.string()).optional(),
});

export const clientController = {

    // Register
    async register(req: Request, res: Response, next: NextFunction) {
        try {
            const body = registerClientSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            // FIXED: was 'regsiter' typo
            const { client, rawSecret } = await clientService.register(req.user!.id, body.data);

            res.status(201).json({
                client: clientService.sanitize(client),
                ...(rawSecret && { clientSecret: rawSecret }),
            });
        } catch (err) {
            next(err);
        }
    },

    // List own clients
    async listMine(req: Request, res: Response, next: NextFunction) {
        try {
        
            const clients = await clientRepository.findAllByOwner(req.user!.id);

            const userClients = clients.filter((c) => c.name !== "system");
            res.json(userClients.map(clientService.sanitize));
        } catch (err) {
            next(err);
        }
    },

    // Get a single client
    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;
            
            const client = await clientRepository.findByClientId(clientId);
            
            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = client.ownerId === req.user!.id;
            const isAdmin = req.user!.role === "ADMIN";

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            res.json(clientService.sanitize(client));
        } catch (err) {
            next(err);
        }
    },

    // Update client
    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;
            
            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "invalid_client_id", "Invalid client ID");
            }

            const body = updateClientSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            } 

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);

            if (!isOwner) {
                throw new AppError(403, "forbidden", "You do not own this client");
            }

            const updated = await clientRepository.update(clientId, body.data);
            res.json(clientService.sanitize(updated));
        } catch (err) {
            next(err);
        }
    },

    // Rotate secret - FIXED: Added implementation
    async rotateSecret(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const clientExists = await clientRepository.findByClientId(clientId);
            
            if (!clientExists) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const { rawSecret, client } = await clientService.rotateSecret(clientId, req.user!.id);

            res.json({
                message: "Client secret rotated successfully",
                clientSecret: rawSecret,  // Only shown once!
                client: clientService.sanitize(client),
            });
        } catch (err) {
            next(err);
        }
    },

    // Deactivate
    async deactivate(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);
            
            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);
            const isAdmin = req.user!.role === "ADMIN"

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            await clientRepository.deactivate(clientId);
            res.json({ message: "Client deactivated successfully" });
        }catch (err) {
            next(err);
        }
    },

    // Admin: list all
    async listAll(req: Request, res: Response, next: NextFunction) {

        try {

            const clients = await clientRepository.findAll();
            res.json(clients.map(clientService.sanitize));
        } catch (err) {
            next(err);
        }
    }


}