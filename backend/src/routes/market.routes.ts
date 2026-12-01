import { Router } from "express";
import { getMarketData } from "../controllers/market.controller";
import { validate } from "../middleware/validate.middleware";
import { symbolParamSchema } from "../schemas/research.schema";

export const marketRouter = Router();

marketRouter.get("/:symbol", validate(symbolParamSchema, "params"), getMarketData);

