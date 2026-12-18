import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function configure(config, origin) {
  if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com$/.test(origin || '') || /replace-with/i.test(origin)) {
    throw Error('Set RENDER_API_ORIGIN to the actual HTTPS Render service origin, with no trailing slash.')
  }
  const [api, spa] = config.rewrites
  if (api.source !== '/api/:path*' || spa.destination !== '/index.html') throw Error('Check API rewrite order')
  api.destination = origin + '/api/:path*'
  return config
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('../vercel.json', import.meta.url)
  const current = JSON.parse(readFileSync(file, 'utf8'))
  const next = configure(current, process.env.RENDER_API_ORIGIN)
  writeFileSync(file, JSON.stringify(next, null, 2) + '\n')
}
