import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tesarsoft.smym.biblegames',
  appName: 'Selah - Daily Bible Challenges',
  webDir: 'dist',
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
    LocalNotifications: {
      smallIcon: "ic_stat_reading_reminder",
      iconColor: "#EAB308",
    },
  },
  server: {
    url: "https://smymgame.tesarsoft.com",
    allowNavigation: [
      "youth.columbuschurch.org",
      "*.youth.columbuschurch.org",
      "smymgame.tesarsoft.com",
      "*.smymgame.tesarsoft.com"
    ]
  }
};

export default config;