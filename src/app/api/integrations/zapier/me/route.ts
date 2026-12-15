import { apiOk, authenticateApi } from "@/lib/api/auth";

/** Zapier connection test (authentication "test" request): who this token belongs to. */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read", activeOnly: false });
  if (caller instanceof Response) return caller;
  return apiOk({ id: caller.user.id, name: caller.user.organizationName ?? caller.user.name, role: caller.user.role, scopes: caller.scopes });
}
