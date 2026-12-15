"use client";

import { useI18n } from "@/components/i18n-provider";
import { Alert, Button, Input } from "@/components/ui";
import { useFormAction } from "@/components/ui/use-form-action";
import type { ApiScope } from "@/db/schema";
import type { FormState } from "@/lib/validation";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export const SCOPE_LABEL: Record<ApiScope, string> = {
  read: "Read your donations, requests and tasks",
  "donations:write": "Post and update donations",
  "inventory:write": "Manage inventory and sensors",
  webhooks: "Subscribe to events (Zapier, n8n)",
  "ml:publish": "Publish trained models",
};

/** Lists active tokens (revoke buttons are server-action forms) and creates new ones. */
export function ApiTokens({
  tokens,
  scopes,
  create,
  revoke,
}: {
  tokens: { id: string; name: string; scopes: string; lastUsed: string | null; created: string }[];
  scopes: ApiScope[];
  create: Action;
  /** The revokeToken server action; bound to each token id here. */
  revoke: (id: string, formData?: FormData) => Promise<void>;
}) {
  const { state, action, onSubmit, pending } = useFormAction(create);
  const { t } = useI18n();
  return (
    <div className="space-y-5">
      {tokens.length > 0 && (
        <ul className="divide-y divide-cream-200 text-sm">
          {tokens.map((token) => (
            <li key={token.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="font-semibold text-brand-950">{token.name}</p>
                <p className="truncate text-xs text-ink-500">
                  {token.scopes.split(",").join(" · ")} · {token.lastUsed ? t("last used {when}", { when: token.lastUsed }) : t("never used")}
                </p>
              </div>
              <form action={revoke.bind(null, token.id)}>
                <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                  {t("Revoke")}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form action={action} onSubmit={onSubmit} className="space-y-3" noValidate>
        {state?.message && <Alert tone="error">{state.message}</Alert>}
        {state?.success && (
          <Alert tone="success">
            <span className="break-all">{state.success}</span>
          </Alert>
        )}
        <Input label="Token name" name="tokenName" placeholder="e.g. Zapier, Cursor, inventory agent" error={state?.errors?.name} />
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-800">{t("Permissions")}</legend>
          <div className="space-y-1.5">
            {scopes.map((scope) => (
              <label key={scope} className="flex items-center gap-2 text-sm text-ink-700">
                <input type="checkbox" name="scopes" value={scope} defaultChecked={scope === "read"} className="size-4 accent-brand-600" />
                <span>
                  {t(SCOPE_LABEL[scope])} <code className="text-xs text-ink-500">{scope}</code>
                </span>
              </label>
            ))}
          </div>
          {state?.errors?.scopes && <p className="mt-1 text-sm text-red-700">{t(state.errors.scopes[0])}</p>}
        </fieldset>
        <Button type="submit" variant="outline" loading={pending} className="rounded-full">
          {t("Create token")}
        </Button>
      </form>
    </div>
  );
}
