import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// API_PROXY_TARGET lets the browser tests point a second dev server at a second backend.
const api = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Discover the lazy graph dependency before a first dev visit can trigger a reload.
  optimizeDeps: { include: ['@xyflow/react', 'echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers'] },
  server: { proxy: { '/api': api } },
  preview: { proxy: { '/api': api } },
})
