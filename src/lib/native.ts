"use client";

type Bridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
};

function bridge(): Bridge | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { Capacitor?: Bridge }).Capacitor ?? null;
}

export function isNative(): boolean {
  return Boolean(bridge()?.isNativePlatform?.());
}

export async function hapticSelection() {
  if (!isNative()) return;
  const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
  await Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
}

export async function nativeShare(title: string, text: string): Promise<boolean> {
  if (!isNative()) return false;
  const { Share } = await import("@capacitor/share");
  await Share.share({ title, text, dialogTitle: title });
  return true;
}

export async function cachePlan(id: string, payload: unknown) {
  const value = JSON.stringify(payload);
  if (!isNative()) {
    try {
      localStorage.setItem(`agentledger-plan-${id}`, value);
    } catch {
      /* private mode */
    }
    return;
  }
  const { Preferences } = await import("@capacitor/preferences");
  const existing = await Preferences.get({ key: "plan-index" });
  const ids = new Set<string>(existing.value ? (JSON.parse(existing.value) as string[]) : []);
  ids.add(id);
  await Preferences.set({ key: `plan:${id}`, value });
  await Preferences.set({ key: "plan-index", value: JSON.stringify([...ids]) });
}

/**
 * Android push needs Firebase (google-services.json) compiled into the app. Without it, the native
 * PushNotifications.register() call throws inside Capacitor and crashes the whole app, which right
 * after sign-in looked like a loop back to the Play Store. Keep Android push off until a build with
 * Firebase ships and NEXT_PUBLIC_ANDROID_PUSH=1 is set.
 */
function pushSupported(): boolean {
  const platform = bridge()?.getPlatform?.();
  if (platform === "android") return process.env.NEXT_PUBLIC_ANDROID_PUSH === "1";
  return platform === "ios";
}

export async function registerPushAndCache() {
  if (!isNative() || !pushSupported()) return;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") return;
  await PushNotifications.register();
  await PushNotifications.addListener("registration", async (token) => {
    await fetch("/api/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token.value, platform: bridge()?.getPlatform?.() || "unknown" }),
    }).catch(() => undefined);
  });
}

/** Remove plan summaries cached on this device, so the next person to sign in does not see them. */
export async function clearLocalCache() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("agentledger-plan-")) localStorage.removeItem(key);
    }
  } catch {
    /* private mode */
  }
  if (!isNative()) return;
  const { Preferences } = await import("@capacitor/preferences");
  const existing = await Preferences.get({ key: "plan-index" }).catch(() => ({ value: null }));
  const ids: string[] = existing.value ? (JSON.parse(existing.value) as string[]) : [];
  for (const id of ids) await Preferences.remove({ key: `plan:${id}` }).catch(() => undefined);
  await Preferences.remove({ key: "plan-index" }).catch(() => undefined);
}
