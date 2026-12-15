import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { parseInventoryFile, MAX_IMPORT_BYTES } from "@/lib/intake";
import { addInventoryItems } from "@/lib/inventory/service";

/**
 * Bulk import (multipart field "file"): CSV, TSV, XLSX, JSON, XML, Markdown, HTML, PDF, images
 * (OCR) or voice notes (speech-to-text). ?dryRun=1 parses and validates without saving.
 */
export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "inventory:write", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return apiError(400, "Attach a file in the multipart field “file”.");
  if (file.size > MAX_IMPORT_BYTES) return apiError(413, "File is larger than 5 MB.");
  try {
    const result = await parseInventoryFile({ name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
    const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
    const added = dryRun ? 0 : await addInventoryItems(caller.user.id, result.rows, result.source);
    return apiOk({ source: result.source, engine: result.engine, parsed: result.rows.length, added, errors: result.errors.slice(0, 50) });
  } catch (error) {
    return apiError(422, error instanceof Error ? error.message : "Could not read that file.");
  }
}
