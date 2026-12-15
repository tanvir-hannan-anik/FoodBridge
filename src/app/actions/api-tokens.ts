"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/dal";
import { createApiToken, revokeApiToken } from "@/lib/api-tokens/service";
import { isId } from "@/lib/utils";
import { apiTokenSchema, fieldErrors, formValues, type FormState } from "@/lib/validation";

/*
 * Personal API tokens (Segment 24) for the REST API v1, the MCP servers (HTTP, stdio, SSE,
 * WebSocket), the Python MCP servers and agents, Zapier and n8n. Stored hashed; shown once.
 */

export async function createToken(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // The field is "tokenName": the profile page already has a "name" input, and Field ids come from names.
  const parsed = apiTokenSchema.safeParse({ name: formValues(formData).tokenName, scopes: formData.getAll("scopes") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const result = await createApiToken(user, parsed.data.name, parsed.data.scopes);
  if (typeof result === "string") return { message: result };
  revalidatePath("/profile");
  return { success: `Token created. Copy it now — it won’t be shown again: ${result.token}` };
}

export async function revokeToken(tokenId: string) {
  const user = await requireUser();
  if (!isId(tokenId)) return;
  await revokeApiToken(user.id, tokenId);
  revalidatePath("/profile");
}
