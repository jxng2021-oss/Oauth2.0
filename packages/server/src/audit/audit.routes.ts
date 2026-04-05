import { Router } from "express";

export const auditRoutes = Router();

auditRoutes.get("/health", (_req, res) => {
  res.json({ message: "audit stub" });
});