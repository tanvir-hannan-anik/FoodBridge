import "server-only";

import { desc, eq } from "drizzle-orm";
import * as z from "zod";
import { getDb } from "@/db";
import { mlModels, type User } from "@/db/schema";
import { recordActivity } from "@/lib/admin/log";

/*
 * Model registry (ml_models). The data platform (data-platform/ml) trains models offline and
 * publishes them with `POST /api/v1/ml/models` using an admin API token:
 *   waste_risk          scikit-learn LogisticRegression / GradientBoosting distilled to a logistic   (type "logistic")
 *   waste_risk_mlp      PyTorch MLP, weights exported layer by layer                                (type "mlp")
 *   donation_forecast   Prophet (or statsmodels Holt-Winters) daily forecast                        (type "forecast")
 *   sensor_anomaly      IsolationForest summary: per-device temperature bands                       (type "bands")
 * The app runs inference in TypeScript from the latest version; payloads are validated here.
 */

const scaler = z.object({ mean: z.array(z.number()), scale: z.array(z.number()) }).optional();

export const modelPayloadSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("logistic"), features: z.array(z.string()).min(1), coef: z.array(z.number()), intercept: z.number(), scaler }),
  z.object({
    type: z.literal("mlp"),
    features: z.array(z.string()).min(1),
    scaler,
    layers: z
      .array(z.object({ weight: z.array(z.array(z.number())), bias: z.array(z.number()), activation: z.enum(["relu", "sigmoid", "tanh", "none"]) }))
      .min(1)
      .max(8),
  }),
  z.object({
    type: z.literal("forecast"),
    method: z.string(),
    points: z.array(z.object({ date: z.string(), yhat: z.number(), lower: z.number(), upper: z.number() })).max(400),
  }),
  z.object({ type: z.literal("bands"), devices: z.record(z.string(), z.object({ low: z.number(), high: z.number() })) }),
]);
export type ModelPayload = z.infer<typeof modelPayloadSchema>;

export const publishModelSchema = z.object({
  name: z.enum(["waste_risk", "waste_risk_mlp", "donation_forecast", "sensor_anomaly"]),
  version: z.string().trim().min(1).max(40),
  framework: z.string().trim().min(1).max(60),
  trainedAt: z.coerce.date(),
  metrics: z.record(z.string(), z.number()).optional(),
  payload: modelPayloadSchema,
});

export async function publishModel(user: User, input: z.infer<typeof publishModelSchema>) {
  const db = await getDb();
  const [row] = await db
    .insert(mlModels)
    .values({
      name: input.name,
      version: input.version,
      framework: input.framework,
      trainedAt: input.trainedAt,
      metrics: input.metrics ? JSON.stringify(input.metrics) : null,
      payload: JSON.stringify(input.payload),
      publishedBy: user.id,
    })
    .onConflictDoUpdate({
      target: [mlModels.name, mlModels.version],
      set: { payload: JSON.stringify(input.payload), framework: input.framework, trainedAt: input.trainedAt, metrics: input.metrics ? JSON.stringify(input.metrics) : null },
    })
    .returning({ id: mlModels.id });
  cache.delete(input.name); // the next prediction in this process uses the new version straight away
  await recordActivity({ actorId: user.id, action: "ml_model_published", targetType: "user", targetId: user.id, note: `${input.name}@${input.version} (${input.framework})` });
  return row.id;
}

const cache = new Map<string, { at: number; value: { version: string; framework: string; payload: ModelPayload } | null }>();

/** Latest published version of a model (cached 60 s per process), or null. */
export async function latestModel(name: string) {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const db = await getDb();
  const [row] = await db.select().from(mlModels).where(eq(mlModels.name, name)).orderBy(desc(mlModels.createdAt)).limit(1);
  const parsed = row ? modelPayloadSchema.safeParse(JSON.parse(row.payload)) : null;
  const value = row && parsed?.success ? { version: row.version, framework: row.framework, payload: parsed.data } : null;
  cache.set(name, { at: Date.now(), value });
  return value;
}

export async function listModels(limit = 20) {
  const db = await getDb();
  return db
    .select({ name: mlModels.name, version: mlModels.version, framework: mlModels.framework, metrics: mlModels.metrics, trainedAt: mlModels.trainedAt, createdAt: mlModels.createdAt })
    .from(mlModels)
    .orderBy(desc(mlModels.createdAt))
    .limit(limit);
}
