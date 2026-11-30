import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env.CAPACITOR_SERVER_URL;
const appId = process.env.AGENTLEDGER_APP_ID || "app.agentledger";

const config: CapacitorConfig = {
  appId,
  appName: "AgentLedger",
  webDir: "mobile/www",
  server: serverUrl
    ? { url: serverUrl, cleartext: serverUrl.startsWith("http://"), androidScheme: "https" }
    : undefined,
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: "#1E5BD8",
      androidScaleType: "CENTER",
      showSpinner: false,
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
