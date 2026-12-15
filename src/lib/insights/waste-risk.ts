import "server-only";

import type { FoodCategory, FoodCondition } from "@/db/schema";
import { latestModel, type ModelPayload } from "./models";

/*
 * Waste-risk prediction: the probability that a stock line or donation is wasted before it is
 * sold, discounted or delivered.
 *
 * Inference order:
 *   1. PyTorch MLP   (`waste_risk_mlp`, trained by data-platform/ml/train_waste_mlp.py)
 *   2. scikit-learn  (`waste_risk`, trained by data-platform/ml/train_waste_risk.py)
 *   3. BASELINE      a hand-set logistic prior, documented below, used until a model is published
 * All three take the same FEATURES, so the Python training code and this file must agree.
 */

export const FEATURES = ["hours_to_expiry", "perishability", "condition", "ambient_temp_c", "storage_excursion", "log_quantity"] as const;
export type WasteFeatures = Record<(typeof FEATURES)[number], number>;

/** How quickly each category spoils at room temperature in Dhaka (0 = shelf-stable, 1 = cooked food). */
export const PERISHABILITY: Record<FoodCategory, number> = {
  cooked: 1,
  dairy: 0.9,
  raw: 0.85,
  fruits_veg: 0.7,
  bakery: 0.5,
  other: 0.5,
  packaged: 0.2,
};
export const CONDITION_SCORE: Record<FoodCondition, number> = { fresh: 0, good: 0.5, consume_soon: 1 };

/**
 * Baseline prior (not trained): fewer hours left, more perishable, worse condition, hotter weather
 * and fridge temperature excursions all raise the risk. Hours are capped at 168 (a week).
 */
const BASELINE: Extract<ModelPayload, { type: "logistic" }> = {
  type: "logistic",
  features: [...FEATURES],
  coef: [-0.06, 1.8, 1.2, 0.05, 2.5, 0.15],
  intercept: -1.6,
};

export function buildFeatures(input: {
  expiresAt: Date;
  category: FoodCategory;
  condition?: FoodCondition;
  ambientTemp: number;
  excursion?: number;
  quantity: number;
  now?: Date;
}): WasteFeatures {
  const hours = (input.expiresAt.getTime() - (input.now ?? new Date()).getTime()) / 3_600_000;
  return {
    hours_to_expiry: Math.max(-24, Math.min(168, hours)),
    perishability: PERISHABILITY[input.category],
    condition: CONDITION_SCORE[input.condition ?? "good"],
    ambient_temp_c: input.ambientTemp - 25,
    storage_excursion: Math.max(0, Math.min(1, input.excursion ?? 0)),
    log_quantity: Math.log1p(Math.max(0, input.quantity)),
  };
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const ACT = { relu: (x: number) => Math.max(0, x), sigmoid, tanh: Math.tanh, none: (x: number) => x };

function vectorFor(model: { features: string[]; scaler?: { mean: number[]; scale: number[] } }, f: WasteFeatures) {
  return model.features.map((name, i) => {
    const raw = f[name as keyof WasteFeatures] ?? 0;
    return model.scaler ? (raw - (model.scaler.mean[i] ?? 0)) / (model.scaler.scale[i] || 1) : raw;
  });
}

/** Runs a logistic or MLP payload. Exported for tests and the model smoke script. */
export function runModel(model: ModelPayload, f: WasteFeatures): number {
  if (model.type === "logistic") {
    const x = vectorFor(model, f);
    return sigmoid(model.intercept + x.reduce((s, v, i) => s + v * (model.coef[i] ?? 0), 0));
  }
  if (model.type === "mlp") {
    let x = vectorFor(model, f);
    for (const layer of model.layers) x = layer.weight.map((row, j) => ACT[layer.activation](row.reduce((s, w, i) => s + w * (x[i] ?? 0), 0) + layer.bias[j]));
    return Math.max(0, Math.min(1, x[0]));
  }
  throw new Error(`model type ${model.type} cannot score waste risk`);
}

export type RiskBand = "low" | "medium" | "high" | "critical";
export const bandOf = (p: number): RiskBand => (p >= 0.8 ? "critical" : p >= 0.55 ? "high" : p >= 0.3 ? "medium" : "low");

export async function predictWasteRisk(f: WasteFeatures) {
  const mlp = await latestModel("waste_risk_mlp");
  const logistic = mlp ? null : await latestModel("waste_risk");
  const chosen = mlp ?? logistic;
  const risk = runModel(chosen?.payload ?? BASELINE, f);
  return { risk, band: bandOf(risk), model: chosen ? `${mlp ? "waste_risk_mlp" : "waste_risk"}@${chosen.version} (${chosen.framework})` : "baseline prior" };
}
