import { splitSentences } from "./sentences";

/*
 * Knowledge graph over the approved knowledge base (used by Graph RAG and Graphify compression).
 *
 * Nodes are FoodBridge concepts from a fixed ontology (roles, workflow states, objects, rules,
 * channels). Each concept has English and Bangla aliases. Edges come from two sources:
 *   - the domain model: typed relations we know are true (donor —posts→ donation,
 *     PENDING —next→ MATCHED…), taken from the same workflow the app enforces;
 *   - the text: concepts mentioned in the same sentence get a weighted `related_to` edge.
 * Everything is deterministic, so the graph is rebuilt instantly and identically on every server.
 */

export type EntityType = "role" | "status" | "object" | "rule" | "channel" | "feature";
export type Entity = { id: string; label: string; type: EntityType; aliases: RegExp };
export type Relation = { from: string; to: string; label: string; weight: number };

const e = (id: string, label: string, type: EntityType, aliases: string): Entity => ({
  id,
  label,
  type,
  aliases: new RegExp(`(?:^|[^a-zঀ-৿])(?:${aliases})(?=$|[^a-zঀ-৿])`, "i"),
});

export const ENTITIES: Entity[] = [
  e("donor", "Donor", "role", "donors?|restaurants?|hotels?|shops?|households?|দাতা"),
  e("ngo", "NGO", "role", "ngos?|shelters?|community kitchens?|এনজিও"),
  e("volunteer", "Volunteer", "role", "volunteers?|স্বেচ্ছাসেবক"),
  e("admin", "Admin", "role", "admins?|foodbridge team|অ্যাডমিন"),
  e("donation", "Donation", "object", "donations?|surplus food|post(?:ed|ing)? food|donate|দান"),
  e("food_request", "Food request", "object", "food requests?|needs?|request(?:s|ed)?|অনুরোধ"),
  e("match", "Match", "object", "match(?:es|ed|ing)?|allocat(?:e|ed|ion)"),
  e("pickup", "Pickup", "object", "pick ?ups?|picked up|collect(?:s|ed|ion)?|fetch(?:es|ed)?"),
  e("delivery", "Delivery", "object", "deliver(?:y|ies|ed|s)?|drop[- ]off|brings?|carr(?:y|ies|ied)|transport(?:s|ed)?"),
  e("meals", "Meals served", "object", "meals?|people served|distribut(?:ed|ion)"),
  e("expiry", "Best-before / expiry", "rule", "expir(?:y|es|ed)|best[- ]before|expiring soon|মেয়াদ"),
  e("safety", "Food safety", "rule", "safety|safe|unsafe|safety check|hold"),
  e("verification", "Verification", "rule", "verif(?:y|ied|ication)"),
  e("privacy", "Privacy & contacts", "rule", "privacy|phone|contact details?|personal data"),
  e("dispatch", "Volunteer dispatch", "rule", "nearest|offered|one at a time|accept or decline|available volunteers?"),
  e("map", "Maps & live location", "feature", "maps?|live location|route|pin"),
  e("notification", "Notifications", "channel", "notifications?|alerts?|bell|email|sms"),
  e("chat", "WhatsApp / Messenger", "channel", "whatsapp|messenger|chat apps?|link \\d+"),
  e("assistant", "AI assistant", "feature", "assistant|ai"),
  e("dashboard", "Dashboards & reports", "feature", "dashboards?|reports?|over time"),
  e("inventory", "Inventory intelligence", "feature", "inventory|stock|near[- ]expiry|discount"),
  e("sensor", "Cold-chain sensors", "feature", "sensors?|fridge|freezer|temperature|iot"),
  e("api", "API & MCP access", "feature", "api tokens?|mcp|agents?|zapier|webhooks?"),
  e("PENDING", "Pending", "status", "pending|created"),
  e("MATCHED", "Matched", "status", "matched"),
  e("ASSIGNED", "Volunteer assigned", "status", "volunteer assigned|assigned"),
  e("PICKED_UP", "Picked up", "status", "picked up"),
  e("IN_TRANSIT", "In transit", "status", "in transit|start delivery"),
  e("DELIVERED", "Delivered", "status", "delivered"),
  e("COMPLETED", "Completed", "status", "completed|distributed"),
  e("CANCELLED", "Cancelled", "status", "cancel(?:led|s)?"),
  e("EXPIRED", "Expired", "status", "expired"),
];

/** Relations that follow from the platform's rules (not from text), so they are always present. */
const DOMAIN_RELATIONS: [string, string, string][] = [
  ["donor", "donation", "posts"],
  ["ngo", "food_request", "creates"],
  ["ngo", "donation", "requests"],
  ["donor", "match", "accepts NGO request"],
  ["ngo", "match", "accepts system match"],
  ["volunteer", "pickup", "performs"],
  ["volunteer", "delivery", "performs"],
  ["ngo", "meals", "records"],
  ["admin", "verification", "performs"],
  ["admin", "safety", "places hold"],
  ["verification", "ngo", "required for"],
  ["verification", "volunteer", "required for"],
  ["expiry", "donation", "limits"],
  ["safety", "match", "blocks"],
  ["dispatch", "volunteer", "offers task to"],
  ["match", "dispatch", "triggers"],
  ["inventory", "donation", "becomes"],
  ["sensor", "safety", "informs"],
  ["chat", "donation", "can create"],
  ["PENDING", "MATCHED", "next"],
  ["MATCHED", "ASSIGNED", "next"],
  ["ASSIGNED", "PICKED_UP", "next"],
  ["PICKED_UP", "IN_TRANSIT", "next"],
  ["PICKED_UP", "DELIVERED", "next"],
  ["IN_TRANSIT", "DELIVERED", "next"],
  ["DELIVERED", "COMPLETED", "next"],
  ["PENDING", "CANCELLED", "can become"],
  ["PENDING", "EXPIRED", "can become"],
];

/** How often each concept is mentioned in the text (alias matches). */
export function entityCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const en of ENTITIES) {
    const n = text.match(new RegExp(en.aliases.source, "gi"))?.length ?? 0;
    if (n) counts.set(en.id, n);
  }
  return counts;
}

export function entitiesIn(text: string): string[] {
  return ENTITIES.filter((en) => en.aliases.test(text)).map((en) => en.id);
}

export type KnowledgeGraph = { nodes: Entity[]; edges: Relation[]; neighbours: Map<string, Relation[]> };

/** Builds the graph from the domain relations plus sentence-level co-occurrence in the given texts. */
export function buildKnowledgeGraph(texts: string[]): KnowledgeGraph {
  const edges = new Map<string, Relation>();
  for (const [from, to, label] of DOMAIN_RELATIONS) edges.set(`${from}|${to}|${label}`, { from, to, label, weight: 3 });
  for (const text of texts) {
    for (const sentence of splitSentences(text)) {
      const ids = entitiesIn(sentence);
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const [a, b] = [ids[i], ids[j]].sort();
          const key = `${a}|${b}|related_to`;
          const edge = edges.get(key) ?? { from: a, to: b, label: "related_to", weight: 0 };
          edge.weight += 1;
          edges.set(key, edge);
        }
      }
    }
  }
  const neighbours = new Map<string, Relation[]>();
  for (const edge of edges.values()) {
    for (const id of [edge.from, edge.to]) neighbours.set(id, [...(neighbours.get(id) ?? []), edge]);
  }
  return { nodes: ENTITIES, edges: [...edges.values()], neighbours };
}

export const labelOf = (id: string) => ENTITIES.find((en) => en.id === id)?.label ?? id;
