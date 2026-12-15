/*
 * Rule engine (non-AI heuristics) that turns a waste-risk score into an action for a shop,
 * supermarket or grocery partner. Rules are data: evaluated top to bottom, first match wins,
 * and every recommendation carries the id of the rule that produced it, so it can be explained
 * and audited. Thresholds live here, nowhere else.
 */

export type InventoryAction = "discard" | "check_storage" | "donate" | "discount" | "keep";

export type RuleInput = { hoursToExpiry: number; risk: number; excursion: number; category: string; status: string };
export type Recommendation = { action: InventoryAction; discountPct: number | null; ruleId: string; reason: string };

type Rule = { id: string; when: (i: RuleInput) => boolean; then: (i: RuleInput) => Omit<Recommendation, "ruleId"> };

export const INVENTORY_RULES: Rule[] = [
  {
    id: "R1-expired",
    when: (i) => i.hoursToExpiry <= 0,
    then: () => ({ action: "discard", discountPct: null, reason: "Past its best-before time: remove it from sale and don’t donate it." }),
  },
  {
    id: "R2-cold-chain",
    when: (i) => i.excursion >= 0.25 && ["cooked", "dairy", "raw"].includes(i.category),
    then: () => ({ action: "check_storage", discountPct: null, reason: "Its fridge was out of the safe range for a while. Check it before selling or donating." }),
  },
  {
    id: "R3-donate-now",
    when: (i) => i.hoursToExpiry <= 12 && i.risk >= 0.55,
    then: () => ({ action: "donate", discountPct: null, reason: "High risk of waste within 12 hours: donate it now so an NGO can collect it in time." }),
  },
  {
    id: "R4-deep-discount",
    when: (i) => i.hoursToExpiry <= 36 && i.risk >= 0.4,
    then: () => ({ action: "discount", discountPct: 50, reason: "Likely to go unsold before it expires: a 50% markdown, then donate what’s left." }),
  },
  {
    id: "R5-light-discount",
    when: (i) => i.hoursToExpiry <= 96 && i.risk >= 0.3,
    then: (i) => ({ action: "discount", discountPct: i.risk >= 0.35 ? 30 : 20, reason: "Moving slowly for its shelf life: a small markdown keeps it selling." }),
  },
  {
    id: "R6-keep",
    when: () => true,
    then: () => ({ action: "keep", discountPct: null, reason: "Low risk: keep selling at the normal price." }),
  },
];

export function recommendAction(input: RuleInput): Recommendation {
  const rule = INVENTORY_RULES.find((r) => r.when(input))!;
  return { ...rule.then(input), ruleId: rule.id };
}
