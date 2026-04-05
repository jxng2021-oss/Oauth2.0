import { Router } from "express";

export const oauthRoutes = Router();

// Stubs - will be implmented module by module
oauthRoutes.get("/authorize", (_req, res) => {
    res.json({ message: "authorize stub" });
});

oauthRoutes.post("/token", (_req, res) => {
    res.json({ message: "token stub" });
});

oauthRoutes.get("/userinfo", (_req, res) => {
    res.json({ message: "userinfo stub" });
});

oauthRoutes.post("/revoke", (_req, res) => {
    res.json({ message: "revoke stub" });
});