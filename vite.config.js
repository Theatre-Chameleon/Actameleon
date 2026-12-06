import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: 'Actameleon',
        short_name: 'Actameleon',
        description: 'Theatrical script reader and rehearsal tool',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#242424',
        background_color: '#242424',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        // Only the app shell is precached (the default glob takes js, css and
        // html). Scripts are deliberately left out: they are cached one by
        // one, the first time each is opened.
        runtimeCaching: [
          {
            // Network first, so an online device always gets the script as
            // currently deployed and the cached copy is only the fallback.
            urlPattern: /\/scripts\/[^/]+\.json$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'scripts',
              networkTimeoutSeconds: 4,
              cacheableResponse: { statuses: [200] }
            }
          }
        ]
      }
    })
  ],
})
