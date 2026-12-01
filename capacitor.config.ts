// Capacitor Mobile App Configuration for Android (.apk / .aab) and iOS (.ipa / TestFlight)
// Usage locally with Capacitor CLI installed: npx cap add android && npx cap add ios && npm run build && npx cap sync
const config = {
  appId: 'com.sevensundayetms.app',
  appName: 'Seven Sunday ETMS',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#18243A',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#18243A',
    },
  },
};

export default config;
