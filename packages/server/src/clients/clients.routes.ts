import { Router } from "express";

export const clientRoutes = Router();

clientRoutes.get("/health", (_req, res) => {
  res.json({ message: "clients stub" });
});