import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Discover the lazy graph dependency before a first dev visit can trigger a reload.
  optimizeDeps: { include: ['@xyflow/react', 'echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers'] },
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  preview: { proxy: { '/api': 'http://127.0.0.1:8000' } },
})
