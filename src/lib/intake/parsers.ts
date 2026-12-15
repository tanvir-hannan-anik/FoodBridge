import "server-only";

import { XMLParser } from "fast-xml-parser";

/*
 * Structured-format parsers for bulk import (Segment 24). Each one turns a file into a header row
 * plus records (string → value), so a single normaliser (index.ts) maps them onto inventory rows.
 *   CSV / TSV     RFC 4180 quoting, auto-detected delimiter (, ; tab |)
 *   JSON          array of objects, or { items | data | inventory: [...] }
 *   XML           repeating elements (<item>, <product>, <row>…) via fast-xml-parser
 *   Markdown      pipe tables
 *   HTML          <table> rows (tags stripped, entities decoded)
 *   XLSX          first worksheet via read-excel-file
 *   PDF           text layer via unpdf (pdf.js), then text extraction (index.ts)
 */

export type Records = Record<string, unknown>[];

/** RFC 4180 CSV parser (quoted fields, escaped quotes, newlines inside quotes). */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = delimiter ?? ([",", ";", "\t", "|"].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delim) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

/** A table (first row = headers) → records. */
export function tableToRecords(table: unknown[][]): Records {
  const [header, ...body] = table;
  if (!header) return [];
  const keys = header.map((h) => String(h ?? "").trim());
  return body.map((cells) => Object.fromEntries(keys.map((k, i) => [k, cells[i] ?? null])));
}

export function parseJsonRecords(text: string): Records {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : (data.items ?? data.data ?? data.inventory ?? data.products ?? data.rows);
  if (!Array.isArray(list)) throw new Error("JSON must be an array of items, or an object with an “items” array.");
  return list.filter((r) => r && typeof r === "object");
}

/** Finds the first array of objects anywhere in a parsed XML document. */
function firstRecordArray(node: unknown): Records | null {
  if (Array.isArray(node) && node.length && typeof node[0] === "object") return node as Records;
  if (node && typeof node === "object") {
    const values = Object.values(node as Record<string, unknown>);
    for (const v of values) if (Array.isArray(v) && v.length && typeof v[0] === "object") return v as Records;
    for (const v of values) {
      const found = firstRecordArray(v);
      if (found) return found;
    }
    // A single repeating element parses as an object, not an array.
    for (const v of values) if (v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x !== "object")) return [v as Record<string, unknown>];
  }
  return null;
}

export function parseXmlRecords(text: string): Records {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", parseTagValue: true, processEntities: true });
  const records = firstRecordArray(parser.parse(text));
  if (!records) throw new Error("No repeating item elements found in the XML.");
  return records;
}

export function parseMarkdownTable(text: string): Records {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("|"));
  const table = lines
    .filter((l) => !/^\|[\s:|-]+\|?$/.test(l)) // skip the |---|:--:| separator row
    .map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
  return tableToRecords(table);
}

const decode = (s: string) =>
  s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

export function parseHtmlTable(html: string): Records {
  const table = html.match(/<table[\s\S]*?<\/table>/i)?.[0];
  if (!table) throw new Error("No <table> found in the HTML.");
  const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => [...m[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => decode(c[1])));
  return tableToRecords(rows.filter((r) => r.length));
}

export async function parseXlsxRecords(bytes: Buffer): Promise<Records> {
  const { readSheet } = await import("read-excel-file/node");
  const data = await readSheet(bytes);
  return tableToRecords(data as unknown[][]);
}

export async function extractPdfText(bytes: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}
