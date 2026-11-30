import { NextResponse } from "next/server";
import { currentUser, runAsUser } from "@/lib/auth";
import { parseCsv, parseIngestPayload } from "@/lib/ingest";
import { ingestNormalized, userIdForIngestKey } from "@/lib/store";

export const runtime = "nodejs";

function presentedKey(request: Request): string | null {
  const header = request.headers.get("authorization") || "";
  const bearer = header.match(/^Bearer\s+(\S+)$/i)?.[1];
  return bearer || request.headers.get("x-agentledger-key") || null;
}

/**
 * Who owns the calls: the holder of a per-user ingest key (scripts, LiteLLM, OTEL exporters),
 * or the signed-in user (ledger page upload).
 */
async function resolveOwner(request: Request): Promise<string | null> {
  const key = presentedKey(request);
  if (key) return userIdForIngestKey(key);
  const user = await currentUser();
  return user?.id ?? null;
}

export async function POST(request: Request) {
  const owner = await resolveOwner(request);
  if (!owner) {
    return NextResponse.json(
      { error: "Unauthorized. Send your ingest key as 'Authorization: Bearer <key>' (create one on the Account page), or sign in." },
      { status: 401 },
    );
  }
  return runAsUser(owner, () => handle(request));
}

async function handle(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  let parsed;
  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: "Attach a CSV or JSON file." }, { status: 400 });
      const text = await file.text();
      parsed = file.name.endsWith(".csv") || text.trimStart().startsWith("workflow") ? parseCsv(text) : parseIngestPayload(JSON.parse(text), "upload");
    } else if (contentType.includes("text/csv")) {
      parsed = parseCsv(await request.text());
    } else {
      parsed = parseIngestPayload(await request.json(), "json");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not parse the body.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  const result = await ingestNormalized(parsed.calls, contentType.includes("multipart") ? "upload" : "api");
  const summary = { accepted: result.accepted, duplicates: result.duplicates, rejected: parsed.rejected };
  if (contentType.includes("multipart/form-data")) {
    const url = new URL("/ledger", request.url);
    url.searchParams.set("ingested", String(result.accepted));
    url.searchParams.set("dupes", String(result.duplicates));
    url.searchParams.set("rejected", String(parsed.rejected.length));
    return NextResponse.redirect(url, 303);
  }
  return NextResponse.json(summary);
}
