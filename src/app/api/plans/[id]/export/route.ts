import { markdownToPdf } from "@/lib/pdf";
import { planToMarkdown } from "@/lib/markdown";
import { routesToLiteLLM, routeToYaml } from "@/lib/router";
import { getPlan, mediaPrices, priceBook, usageCalibration, weeklyLimit } from "@/lib/store";
import { analyzePlan } from "@/lib/optimize";

import { currentUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return Response.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await context.params;
  const stored = await getPlan(id);
  if (!stored) return new Response("Plan not found", { status: 404 });
  const format = new URL(request.url).searchParams.get("format") || "md";
  const book = await priceBook();
  const analysis = analyzePlan(stored.plan, { mediaBook: await mediaPrices(), weeklyLimit: await weeklyLimit(), calibration: await usageCalibration() });
  const markdown = planToMarkdown(stored.plan, book, analysis);
  if (format === "pdf") {
    const pdf = await markdownToPdf(stored.plan.title, markdown);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${id}.pdf"`,
      },
    });
  }
  if (format === "yaml") {
    const yaml = stored.plan.routes.map((route) => routeToYaml(route)).join("\n");
    return new Response(yaml, { headers: { "Content-Type": "text/yaml; charset=utf-8", "Content-Disposition": `attachment; filename="${id}-routes.yaml"` } });
  }
  if (format === "litellm") {
    const yaml = routesToLiteLLM(stored.plan.routes, book);
    return new Response(yaml, { headers: { "Content-Type": "text/yaml; charset=utf-8", "Content-Disposition": `attachment; filename="${id}-litellm.yaml"` } });
  }
  return new Response(markdown, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${id}.md"` } });
}
