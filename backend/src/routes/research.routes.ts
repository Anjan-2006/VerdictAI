import { Router } from "express";
import { chatAboutResearch, deleteResearch, getResearch, getResearchList, getResearchProgress, startResearch } from "../controllers/research.controller";
import { validate } from "../middleware/validate.middleware";
import { chatReportBodySchema, listResearchQuerySchema, researchIdParamSchema, startResearchBodySchema } from "../schemas/research.schema";

export const researchRouter = Router();

researchRouter.post("/", validate(startResearchBodySchema, "body"), startResearch);
researchRouter.get("/", validate(listResearchQuerySchema, "query"), getResearchList);
researchRouter.get("/:id/status", validate(researchIdParamSchema, "params"), getResearchProgress);
researchRouter.post("/:id/chat", validate(researchIdParamSchema, "params"), validate(chatReportBodySchema, "body"), chatAboutResearch);
researchRouter.get("/:id", validate(researchIdParamSchema, "params"), getResearch);
researchRouter.delete("/:id", validate(researchIdParamSchema, "params"), deleteResearch);

