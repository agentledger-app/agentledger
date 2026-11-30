import { UnauthorizedError } from "@/lib/auth";
import { saveDevice } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { token?: string; platform?: string };
  if (!body.token) return Response.json({ error: "token is required" }, { status: 400 });
  try {
    // Saved against the signed-in user (session cookie), so budget pushes only reach their own devices.
    await saveDevice(String(body.token), String(body.platform || "unknown"));
  } catch (error) {
    if (error instanceof UnauthorizedError) return Response.json({ error: error.message }, { status: 401 });
    throw error;
  }
  return Response.json({ ok: true });
}
