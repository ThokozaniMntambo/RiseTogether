import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import { readFileSync } from 'node:fs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  // Hosted browsers must use the same-origin rewrite for cookie/CSRF behavior.
  if (mode === 'production' && (env.VITE_API_URL || process.env.VITE_API_URL || '/api') !== '/api') {
    throw new Error('Production VITE_API_URL must be /api. Configure the backend in vercel.json.')
  }
  if (process.env.VERCEL === '1') {
    const config = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'))
    if (config.rewrites[0].destination.includes('REPLACE-WITH-')) throw new Error('Set the real Render service hostname in Client/vercel.json before deploying.')
  }
  return {
    plugins: [react(), tailwindcss()],
    // Let the voice start request reach its own 40-second deadline first.
    server: { proxy: { '/api': { target: 'http://127.0.0.1:5000', proxyTimeout: 45000 } } },
  }
})
