import { routesToLiteLLM } from "@/lib/router";
import { listRoutes, priceBook } from "@/lib/store";

import { currentUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return Response.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  const route = (await listRoutes()).find((item) => item.id === id);
  if (!route?.spec) return new Response("Route not found", { status: 404 });
  const yaml = routesToLiteLLM([route.spec], await priceBook());
  return new Response(yaml, {
    headers: {
      "Content-Type": "text/yaml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${route.name}-litellm.yaml"`,
    },
  });
}
