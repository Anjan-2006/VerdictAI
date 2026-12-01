import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";
import { RESEARCH_STATUSES } from "../schemas/research.schema";

/**
 * Research report document.
 * Large, provider-shaped payloads are stored as Mixed: they are already validated/normalized
 * by the services (financial data) or by Zod (agent outputs) before being saved.
 */

const workflowErrorSchema = new Schema(
  {
    node: { type: String, required: true },
    message: { type: String, required: true },
    recoverable: { type: Boolean, default: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const sourceSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: ["financial_data", "web"], required: true },
    title: String,
    url: String,
    provider: String,
    publishedDate: { type: String, default: null },
    retrievedAt: String,
  },
  { _id: false },
);

const researchSchema = new Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    companyName: { type: String, default: null },
    researchQuestion: { type: String, required: true },

    // Retrieved data snapshot (facts)
    companyProfile: { type: Schema.Types.Mixed, default: null },
    financialData: { type: Schema.Types.Mixed, default: null },
    stockData: { type: Schema.Types.Mixed, default: null },
    webResearch: { type: Schema.Types.Mixed, default: null },
    sources: { type: [sourceSchema], default: [] },
    dataAvailability: { type: Schema.Types.Mixed, default: {} },

    // Agent findings (AI interpretation)
    researchFindings: { type: Schema.Types.Mixed, default: null },
    bullAnalysis: { type: Schema.Types.Mixed, default: null },
    bearAnalysis: { type: Schema.Types.Mixed, default: null },
    arbiterAnalysis: { type: Schema.Types.Mixed, default: null },
    agentMeta: { type: Schema.Types.Mixed, default: {} },

    // Output + execution tracking
    finalReport: { type: Schema.Types.Mixed, default: null },
    workflowSummary: { type: Schema.Types.Mixed, default: null },
    status: { type: String, enum: RESEARCH_STATUSES, default: "pending", index: true },
    nodeStatus: { type: Schema.Types.Mixed, default: {} },
    error: { type: String, default: null },
    workflowErrors: { type: [workflowErrorSchema], default: [] },
    llmModel: { type: String, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
  },
  {
    timestamps: true, // createdAt / updatedAt
    minimize: false,
    toJSON: {
      versionKey: false,
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = String(ret._id);
        delete ret._id;
        return ret;
      },
    },
  },
);

researchSchema.index({ createdAt: -1 });
researchSchema.index({ symbol: 1, createdAt: -1 });

export type Research = InferSchemaType<typeof researchSchema>;
export type ResearchDocument = HydratedDocument<Research>;

export const ResearchModel = model("Research", researchSchema);

