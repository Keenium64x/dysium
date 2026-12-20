import type { CapacitorConfig } from "@capacitor/cli"

const config: CapacitorConfig = {
  appId: "__APP_ID__",
  appName: "__APP_NAME__",
  webDir: "dist-mobile",
  appendUserAgent: " __APP_SLUG__Native/1",
  server: {
    hostname: "localhost",
    androidScheme: "https",
    cleartext: false,
    allowNavigation: ["__PRODUCTION_HOST__"],
  },
  plugins: {
    CapacitorHttp: { enabled: true },
    App: { disableBackButtonHandler: true },
    Keyboard: { resize: "native", resizeOnFullScreen: true },
    StatusBar: { style: "DARK" },
  },
}

export default config
