import { Router } from "express";
import { healthRouter } from "./health.routes";
import { marketRouter } from "./market.routes";
import { researchRouter } from "./research.routes";

export const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/market", marketRouter);
apiRouter.use("/research", researchRouter);
