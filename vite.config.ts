import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

/**
 * Travel Expense lives at app.cyrix.in/travel, behind the portal's rewrite —
 * the same arrangement as KPI at /kpi and Revive Lab at /revive.
 */
export default defineConfig({
  base: '/travel/',
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  build: {
    outDir: 'dist/travel',
    emptyOutDir: true,
    // New names for every file once (16 Dec): browsers kept a deploy-moment 404 of ClaimPage for a year under the
    // portal's old immutable cache (Platform 7a4114f took it off); renamed files step around those kept answers.
    rollupOptions: { output: { entryFileNames: 'assets/[name]-[hash]-r2.js', chunkFileNames: 'assets/[name]-[hash]-r2.js', assetFileNames: 'assets/[name]-[hash]-r2[extname]' } },
  },
  server: { port: 5178 },
  test: {
    environment: 'node',
  },
} as never)
