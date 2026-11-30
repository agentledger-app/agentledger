"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { authEnabled, currentUser, DEMO_EMAIL, supabaseServer } from "@/lib/auth";
import { deleteCurrentAccount, revokeIngestKey, rotateIngestKey } from "@/lib/store";
import { authErrorMessage, signInWithForm, signUpWithForm } from "@/lib/auth-flow";

export type AuthState = { error?: string; email?: string; mode?: "signin" | "signup" };

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

/** Kept for compatibility; the sign-in form now posts to /api/auth/signin (see lib/auth-route.ts). */
export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const result = await signInWithForm(formData);
  if (!result.ok) return { error: authErrorMessage(result.error), email: result.email, mode: result.mode };
  revalidatePath("/", "layout");
  redirect(result.to);
}

/** Kept for compatibility; the sign-up form now posts to /api/auth/signup. */
export async function signUpAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const result = await signUpWithForm(formData);
  if (!result.ok) return { error: authErrorMessage(result.error), email: result.email, mode: result.mode };
  revalidatePath("/", "layout");
  redirect(result.to);
}

export async function signOutAction() {
  if (authEnabled()) {
    const supabase = await supabaseServer();
    await supabase.auth.signOut({ scope: "local" });
  }
  revalidatePath("/", "layout");
  redirect("/signin?signedout=1");
}

export type KeyState = { key?: string; error?: string };

export async function rotateIngestKeyAction(): Promise<KeyState> {
  const key = await rotateIngestKey();
  revalidatePath("/account");
  return { key };
}

export async function revokeIngestKeyAction() {
  await revokeIngestKey();
  revalidatePath("/account");
}

export type DeleteState = { error?: string };

export async function deleteAccountAction(_prev: DeleteState, formData: FormData): Promise<DeleteState> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (user.email.toLowerCase() === DEMO_EMAIL) {
    return { error: "The shared demo account cannot be deleted. Create your own account to try account deletion." };
  }
  if (field(formData, "confirm").trim().toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  try {
    await deleteCurrentAccount();
  } catch (error) {
    console.error("account deletion failed", error instanceof Error ? error.message : error);
    return { error: "Could not delete the account. Try again." };
  }
  if (authEnabled()) {
    const supabase = await supabaseServer();
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
  revalidatePath("/", "layout");
  redirect("/signin?deleted=1");
}
