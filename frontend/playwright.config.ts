import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('node_modules/.cache/ms-playwright')

export default defineConfig({
  testDir: './tests', fullyParallel: false, workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', browserName: 'chromium', headless: true, trace: 'retain-on-failure' },
  webServer: [
    {
      command: `${process.platform === 'win32' ? '../backend/.venv/Scripts/python.exe' : '../backend/.venv/bin/python'} -m uvicorn app.main:app --app-dir ../backend --host 127.0.0.1 --port 8000 --no-access-log`,
      url: 'http://127.0.0.1:8000/api/v1/health', reuseExistingServer: !process.env.CI,
    },
    { command: `${process.platform === 'win32' ? 'npm.cmd' : 'npm'} run dev`, url: 'http://127.0.0.1:5173', reuseExistingServer: !process.env.CI },
    { command: `${process.platform === 'win32' ? 'npm.cmd' : 'npm'} run preview`, url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
  ],
})
