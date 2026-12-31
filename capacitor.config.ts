import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tesarsoft.smym.biblegames',
  appName: 'Selah',
  // Native apps load the live site via server.url. Keep a tiny placeholder
  // here so cap sync does not pack the Vite web build into the binary.
  webDir: 'capacitor-shell',
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "banner", "list"],
    },
    LocalNotifications: {
      smallIcon: "ic_stat_reading_reminder",
      iconColor: "#D88424",
    },
  },
  server: {
    url: "https://smymgame.tesarsoft.com",
    errorPath: "index.html",
    allowNavigation: [
      "youth.columbuschurch.org",
      "*.youth.columbuschurch.org",
      "smymgame.tesarsoft.com",
      "*.smymgame.tesarsoft.com"
    ]
  }
};

export default config;