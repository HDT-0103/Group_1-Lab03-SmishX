import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('node_modules/.cache/ms-playwright')

const allScannerModes = 'quick,deep,compare'
const python = process.platform === 'win32' ? '"../backend/.venv/Scripts/python.exe"' : '../backend/.venv/bin/python'

export default defineConfig({
  testDir: './tests', fullyParallel: false, workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', browserName: 'chromium', headless: true, trace: 'retain-on-failure' },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --app-dir ../backend --host 127.0.0.1 --port 8000 --no-access-log`,
      url: 'http://127.0.0.1:8000/api/v1/health', reuseExistingServer: !process.env.CI,
    },
    // Dev servers keep all three Scanner tabs so the Quick/Compare code paths stay tested; the default build
    // (preview on 4173, production image) shows only Deep.
    { command: `${process.platform === 'win32' ? 'npm.cmd' : 'npm'} run dev`, url: 'http://127.0.0.1:5173', reuseExistingServer: !process.env.CI, env: { VITE_SCANNER_MODES: allScannerModes } },
    { command: `${process.platform === 'win32' ? 'npm.cmd' : 'npm'} run preview`, url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
    // P7.A async SmishX stack, all test-only: fake SmishX backend (8765) <- web backend (8001) <- dev server (5174).
    { command: `${python} -m uvicorn mock_smishx_backend:app --app-dir ../backend/tests --host 127.0.0.1 --port 8765 --no-access-log`, url: 'http://127.0.0.1:8765/v1/health', reuseExistingServer: !process.env.CI },
    {
      command: `${python} -m uvicorn app.main:app --app-dir ../backend --host 127.0.0.1 --port 8001 --no-access-log`,
      url: 'http://127.0.0.1:8001/api/v1/health', reuseExistingServer: !process.env.CI,
      env: { SMISHX_BACKEND_URL: 'http://127.0.0.1:8765', SMISHX_BACKEND_TOKEN: 'TEST-ONLY-BACKEND-TOKEN', SMISHX_CLIENT_ID_SALT: 'test-only-salt-0123456789', SMISHX_HEALTH_TTL_SECONDS: '1', SMISHX_BACKEND_TIMEOUT_SECONDS: '2' },
    },
    { command: 'npx vite --host 127.0.0.1 --port 5174 --strictPort', url: 'http://127.0.0.1:5174', reuseExistingServer: !process.env.CI, env: { API_PROXY_TARGET: 'http://127.0.0.1:8001', VITE_SCANNER_MODES: allScannerModes } },
  ],
})
