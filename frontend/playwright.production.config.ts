import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('node_modules/.cache/ms-playwright')

export default defineConfig({
  testDir: './production-tests', workers: 1, reporter: 'list',
  outputDir: 'test-results/production',
  use: {
    baseURL: process.env.PRODUCTION_BASE_URL ?? 'http://127.0.0.1:10000',
    browserName: 'chromium', headless: true, trace: 'retain-on-failure',
  },
})
