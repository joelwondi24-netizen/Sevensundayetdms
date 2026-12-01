# Seven Sunday ETMS — Multi-Device Build, Signing & Deployment Guide

This guide covers building, signing, publishing, and verifying Seven Sunday ETMS across **Web/PWA, Chromebook, Android, iPhone/iPad, Windows, macOS, and Linux**.

---

## 1. Progressive Web App (Web, Chromebook, Android Chrome, iOS/iPadOS Safari)

The PWA system (`vite-plugin-pwa`, `manifest.webmanifest`, Workbox `sw.js`, `/public/offline.html`, and all 13 icon sizes in `/public/icons/`) is already built into this repository.

1. Run production build:
   ```bash
   npm run build
   ```
2. Start the server behind HTTPS in production:
   ```bash
   npm start
   ```
3. Verify PWA artifacts:
   - `dist/manifest.webmanifest`
   - `dist/sw.js`
   - `dist/offline.html`
   - `dist/icons/icon-16x16.png` through `dist/icons/icon-512x512.png`
4. **Chromebook**: Open the HTTPS site in Google Chrome on ChromeOS and click **Install Seven Sunday ETMS** in the address bar or `/download`.
5. **iPhone & iPad**: Open `/download` in **Safari**, tap **Share**, and choose **Add to Home Screen**.

---

## 2. Android App (`.apk` & Google Play `.aab`) via Capacitor

**Prerequisites**: Node.js 20+, Android Studio + Android SDK (API 34+), JDK 17, and an Android release keystore (`.jks`).

1. Build the web bundle:
   ```bash
   npm run build
   ```
2. Install Capacitor & initialize Android (one-time in a local build environment):
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
3. Build and sign the release APK / AAB in Android Studio (`Build → Generate Signed Bundle / APK`) or Gradle:
   ```bash
   cd android && ./gradlew assembleRelease
   ```
4. Compute the SHA-256 checksum:
   ```bash
   sha256sum android/app/build/outputs/apk/release/app-release.apk
   ```
5. Sign into Seven Sunday ETMS → **System Admin → App & Download Management**, upload the signed `.apk` (or add the Google Play Store URL), and publish.

---

## 3. iPhone & iPad App (App Store & TestFlight) via Capacitor

**Prerequisites**: macOS with Xcode 15+, Apple Developer Program account, and provisioning profiles.

> **Important**: Never distribute `.apk` files for iOS/iPadOS. iOS apps are distributed exclusively via the Apple App Store, TestFlight, or Safari Home Screen PWA.

1. Build the web bundle & sync iOS project on macOS:
   ```bash
   npm run build
   npm install @capacitor/core @capacitor/cli @capacitor/ios
   npx cap add ios
   npx cap sync ios
   npx cap open ios
   ```
2. In Xcode:
   - Select your Apple Developer Team under **Signing & Capabilities**.
   - Archive (**Product → Archive**) and upload to **App Store Connect** / **TestFlight**.
3. Copy your **App Store** and **TestFlight** invite URLs into **System Admin → App & Download Management → Add Official Store / TestFlight Link**.

---

## 4. Desktop Apps (Windows `.exe` / `.msix`, macOS `.dmg` / `.pkg`, Linux `.AppImage` / `.deb` / `.rpm`)

This project includes `electron/main.cjs`, `electron/preload.cjs`, and `electron-builder.yml`.

**Prerequisites**: Node.js 20+, `electron`, and `electron-builder` (installed in your desktop build CI or local machine). For production trust prompts:
- **Windows**: Authenticode code-signing certificate (EV/OV).
- **macOS**: Apple Developer ID Application + Installer certificates + Apple Notarization (`appleId`, `appleIdPassword`).

1. Build the frontend bundle:
   ```bash
   npm run build
   ```
2. Package for your target OS (`electron-builder.yml` targets all three):
   - **Windows 10/11 (`.exe` NSIS & `.appx`/`.msix`)**:
     ```bash
     npx electron-builder --win --config electron-builder.yml
     ```
   - **macOS Universal (Apple Silicon M-series + Intel `.dmg` & `.pkg`)** *(run on macOS)*:
     ```bash
     npx electron-builder --mac --config electron-builder.yml
     ```
   - **Linux (`.AppImage`, `.deb`, `.rpm`)** *(run on Linux)*:
     ```bash
     npx electron-builder --linux --config electron-builder.yml
     ```
3. Generate SHA-256 checksums for each built artifact in `release/` and upload the signed binaries via **System Admin → App & Download Management**.

---

## 5. Verification Checklist

- Visit `/download` unauthenticated and signed in: verify smart device detection, QR code (`/api/app-downloads/qr`), and PWA installation prompt.
- Verify unuploaded installers display **Coming Soon** rather than dead links.
- Verify iPhone/iPad displays App Store, TestFlight, and Safari Add-to-Home-Screen guidance (no APK).
- Upload an installer binary in **System Admin → App & Download Management** and confirm `GET /api/app-downloads/packages/:id/download` returns the binary with `X-Checksum-SHA256` matching the computed hash.
