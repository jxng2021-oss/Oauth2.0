import { Router } from "express";

export const userRoutes = Router();

userRoutes.get('/health', (_req, res) => {
    res.json({ message: "users stub" });
});