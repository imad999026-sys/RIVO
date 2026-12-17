/**
 * Capacitor configuration for packaging RIVO as a native Android App Bundle (AAB)
 * for Google Play Store distribution.
 *
 * Run:
 *   npm run build
 *   npx cap add android
 *   npx cap sync android
 *   npx cap open android
 */
const config = {
  appId: 'com.rivo.app',
  appName: 'RIVO',
  webDir: 'dist',
  bundledWebRuntime: false,
  backgroundColor: '#070A10',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#070A10',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#070A10',
    },
  },
};

export default config;
