import { fileURLToPath, URL } from 'node:url'
import { dirname } from 'node:path'

import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import { createReviewMiddleware } from './服务端/Temu核价/接口.mjs'

function temuPriceReview(): Plugin {
  const mount = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use(createReviewMiddleware(dirname(server.config.root)))
  }
  return { name: 'temu-price-review', configureServer: mount, configurePreviewServer: mount }
}

export default defineConfig({
  base: './',
  plugins: [vue(), temuPriceReview()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})

