import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env.SERVER_URL;

const config: CapacitorConfig = {
  appId: 'com.hitman.game',
  appName: 'HITMAN',
  webDir: '../web/dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    ...(serverUrl ? { url: serverUrl, errorPath: 'index.html' } : {})
  },
  android: {
    useLegacyBridge: true
  },
  plugins: {
    Geolocation: {
      permissions: ['location']
    },
    Camera: {
      permissions: ['camera', 'photos']
    }
  }
};

export default config;
