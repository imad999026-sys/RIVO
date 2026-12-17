# RIVO — Android Packaging & Google Play Store Release Guide

This guide walks through wrapping the production RIVO web build into a signed Android App Bundle (`.aab`) ready for Google Play Console.

---

## 1. Prerequisites
- **Node.js 20+** and **JDK 17**
- **Android Studio** (Hedgehog or newer) with Android SDK 34+
- **Google Play Console** developer account
- **Production Backend URL** (HTTPS) with environment variables set (see `.env.example`)

---

## 2. Configure Production Environment
Set these server-side environment variables on your production host (never inside client code):
```bash
APP_URL="https://your-rivo-domain.com"
GEMINI_API_KEY="your-gemini-key"
GOOGLE_PLAY_PACKAGE_NAME="com.rivo.app"
GOOGLE_PLAY_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'
```

Build the production frontend bundle:
```bash
npm run build
```

---

## 3. Package as Android App with Capacitor
Install Capacitor core + Android platform + hardware back-button & billing plugins:
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/app @capacitor/splash-screen @capacitor/status-bar
npx cap add android
npx cap sync android
```

> `capacitor.config.ts` in the project root is pre-configured with `appId: "com.rivo.app"`, `appName: "RIVO"`, `webDir: "dist"`, `#070A10` splash/status bar, and HTTPS scheme.

### Google Play Billing Plugin Wiring
1. Install your preferred Capacitor Google Play Billing plugin (e.g., `@revenuecat/purchases-capacitor` or `cordova-plugin-purchase` / native BillingClient v7 bridge).
2. Expose the bridge on `window.RivoPlayBilling` (see `/src/services/googlePlayBilling.ts` for the exact interface: `queryProducts`, `purchaseProduct`, `restorePurchases`).
3. Create matching **Managed (Consumable) Products** in Google Play Console → *Monetize → Products → In-app products* using the exact SKUs in `/src/services/googlePlayBilling.ts`:
   - `rivo_coins_100`
   - `rivo_coins_500`
   - `rivo_coins_1200`
   - `rivo_coins_3000`
   - `rivo_coins_6500`
   - `rivo_coins_15000`
4. Grant your Google Cloud Service Account **Financial Data** permissions in Play Console so `POST /api/billing/google-play/verify` can validate purchase tokens server-side.

---

## 4. Build & Sign the Release AAB
1. Generate an upload keystore (keep this file backed up securely):
   ```bash
   keytool -genkey -v -keystore rivo-upload-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias rivo
   ```
2. Configure signing in `android/app/build.gradle` (using Gradle environment variables, never committed to Git).
3. Build the signed Android App Bundle:
   ```bash
   cd android
   ./gradlew bundleRelease
   ```
4. Your uploadable bundle is generated at:
   `android/app/build/outputs/bundle/release/app-release.aab`

---

## 5. Google Play Store Release Checklist
- [ ] **App Icon & Feature Graphic**: Upload 512×512 PNG (`/public/pwa-512x512.png`) and 1024×500 feature graphic.
- [ ] **Privacy Policy URL**: Host Privacy Policy page & link it in Play Console (also accessible in-app from Auth screen and Settings).
- [ ] **Account Deletion**: Confirmed working in-app under **Profile → Settings → Danger Zone → Delete My Account** (`DELETE /api/account` + Firestore + Firebase Auth deletion). Declare this in Play Console *Data Safety*.
- [ ] **Content Rating (16+ / Teen)**: Complete IARC questionnaire reflecting live voice chat, user-generated content, report/block moderation, and in-app coin purchases.
- [ ] **Google Play Billing Only**: All digital coin packs use Google Play Billing (no external coin payment links inside the Android app).
- [ ] **Permissions**: Declare `RECORD_AUDIO` (voice rooms) and `INTERNET` in `AndroidManifest.xml`.
- [ ] **Testing Track**: Upload `.aab` to **Internal Testing** first, test sign-in, voice room mic, gift sending (single & combo), level-up animation, Play Billing test card purchase, report/block, hardware Back button, and account delete before promoting to Production.
