import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'offline.html',
          'icons/*.png',
        ],
        manifest: {
          id: '/',
          name: 'Seven Sunday ETMS',
          short_name: 'SevenSunday',
          description:
            'Seven Sunday Ethiopia Management System — multi-device installable corporate ERP, Attendance, Payroll, ZKTeco K40 & Supply Chain platform.',
          theme_color: '#18243A',
          background_color: '#18243A',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['business', 'productivity', 'utilities'],
          icons: [
            {src: '/icons/icon-16x16.png', sizes: '16x16', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-32x32.png', sizes: '32x32', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-48x48.png', sizes: '48x48', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-72x72.png', sizes: '72x72', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-128x128.png', sizes: '128x128', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-144x144.png', sizes: '144x144', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-152x152.png', sizes: '152x152', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-180x180.png', sizes: '180x180', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-256x256.png', sizes: '256x256', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-384x384.png', sizes: '384x384', type: 'image/png', purpose: 'any'},
            {src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any'},
            {src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
          ],
          shortcuts: [
            {
              name: 'Executive Dashboard',
              short_name: 'Dashboard',
              description: 'Open Seven Sunday ETMS Executive Dashboard',
              url: '/?module=dashboard',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
            {
              name: 'Download App Center',
              short_name: 'Download',
              description: 'Install Seven Sunday ETMS on mobile and desktop devices',
              url: '/download',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
            {
              name: 'Attendance & K40',
              short_name: 'Attendance',
              description: 'Open live Attendance Register & ZKTeco K40 feed',
              url: '/?module=attendance',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
            {
              name: 'Corporate Chat',
              short_name: 'Chat',
              description: 'Open internal corporate messaging',
              url: '/?module=chat',
              icons: [{src: '/icons/icon-96x96.png', sizes: '96x96', type: 'image/png'}],
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,json}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/iclock\//],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
            {
              urlPattern: /\/api\/app-downloads\/catalog$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'app-downloads-catalog-cache',
                networkTimeoutSeconds: 4,
                expiration: {maxEntries: 10, maxAgeSeconds: 60 * 60 * 24},
                cacheableResponse: {statuses: [0, 200]},
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const baseDir = import.meta.dirname;
          const distDir = path.resolve(baseDir, 'dist');
          const srcAssets = path.resolve(baseDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

