import type { NextRequest } from "next/server";
import { signUpWithForm } from "@/lib/auth-flow";
import { handleAuthPost } from "@/lib/auth-route";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest) {
  return handleAuthPost(request, signUpWithForm);
}
