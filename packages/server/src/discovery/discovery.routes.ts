import { Router } from "express";
import { discoveryController } from "./discovery.controller.js";

export const discoveryRoutes = Router();

discoveryRoutes.get("/.well-known/openid-configuration", discoveryController.getConfiguration);
