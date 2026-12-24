import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"

/**
 * Label versi di footer: tanggal build (WITA) dan commit pendek dari Cloudflare
 * Pages, agar mudah memastikan perangkat sudah memakai versi terbaru.
 */
function appVersionLabel(): string {
  const date = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Makassar",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date())
  const commit = process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7)
  return commit ? `${date} · ${commit}` : date
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersionLabel()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // autoUpdate + skipWaiting/clientsClaim: perangkat dengan versi lama
      // (tanpa login) langsung beralih ke versi baru tanpa menunggu prompt.
      registerType: "autoUpdate",
      injectRegister: false,
      includeAssets: [
        "favicon.svg",
        "logo-ntt.png",
        "icons/apple-touch-icon-180x180.png",
      ],
      manifest: {
        id: "/",
        name: "Kalkulator Pajak Kendaraan NTT",
        short_name: "Kalkulator Pajak",
        description:
          "Kalkulator PKB dan Opsen berdasarkan Pergub NTT No. 64 Tahun 2026.",
        lang: "id-ID",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#ffffff",
        theme_color: "#0a4743",
        categories: ["finance", "utilities", "government"],
        icons: [
          {
            src: "/icons/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        // sw-cleanup.js: menghapus cache lookup kendaraan versi lama saat worker aktif.
        // sw-push.js: menampilkan pengumuman Web Push dan klik notifikasi.
        importScripts: ["/sw-cleanup.js", "/sw-push.js"],
        // sw-cleanup.js harus selalu diambil dari jaringan, bukan precache.
        globIgnores: ["**/node_modules/**/*", "sw-cleanup.js"],
        navigateFallback: "/index.html",
        // Endpoint /api selalu langsung ke jaringan: data sesi, user, dan
        // kendaraan tidak boleh disimpan di cache Service Worker.
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webmanifest}"],
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) =>
              request.destination === "image" &&
              !url.pathname.startsWith("/api/"),
            handler: "CacheFirst",
            options: {
              cacheName: "image-cache",
              cacheableResponse: {
                statuses: [0, 200],
              },
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 30 * 24 * 60 * 60,
                purgeOnQuotaError: true,
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    rolldownOptions: {
      // info.html: halaman publik statis di /info (tanpa login).
      input: { index: "index.html", info: "info.html" },
    },
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
  // `npm run dev` hanya menjalankan Vite (tanpa Pages Functions/D1). Request
  // /api diteruskan ke backend lokal `wrangler pages dev` (port 8788) agar
  // login, sesi, dan lookup bekerja same-origin seperti di production.
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8788",
        // Pertahankan Host localhost agar pemeriksaan Origin (CSRF) dan cookie
        // sesi tetap same-origin dengan halaman dev.
        changeOrigin: false,
      },
    },
  },
})
