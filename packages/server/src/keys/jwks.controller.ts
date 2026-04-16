import type { Request, Response, NextFunction } from "express";
import { keyService } from "./key.service.js";

export const jwksController = {

    async getJwks(req: Request, res: Response, next: NextFunction) {

        try {
            // Ensure keys exist (auto-generates on first call)
            await keyService.getActiveKey();
            
            const jwks = await keyService.getJwks();
            res.setHeader("Cache-Control", "public, max-age=3600");
            res.json(jwks);
        } catch (err) {
            next(err);
        }
    },

    async rotateKeys(req: Request, res: Response, next: NextFunction) {

        try {
            const newKey = await keyService.rotateKeys();
            
            res.json({
                message: "Key rotated successfully",
                kid: newKey.kid,
                createdAt: newKey.createdAt,
            });
        } catch (err) {
            next(err);
        } 
    },

    async getHealth(req: Request, res: Response, next: NextFunction) {
        
        try {
            const key = await keyService.getActiveKey();
            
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

            const { kid } = req.params;

            const status = await keyService.getKeyStatus(kid as string);
            res.json(status);
        } catch (err) {
            next(err);
        }
    }
};