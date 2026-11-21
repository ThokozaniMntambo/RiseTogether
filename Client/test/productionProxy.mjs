// Local HTTPS model of the Vercel static host + external rewrite. Not a cloud deployment.
import { createRequire } from 'node:module'
import { createServer } from 'node:https'
import { request } from 'node:http'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
const require = createRequire(import.meta.url)
const express = require('../../Server/node_modules/express')
export async function startProductionProxy(backend, failure) {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'))
  if (config.rewrites[0].source !== '/api/:path*' || !config.rewrites[0].destination.endsWith('/api/:path*') || config.rewrites[1].destination !== '/index.html') throw new Error('Unexpected Vercel rewrite ordering')
  const directory = resolve('node_modules/.tmp/production-proxy')
  mkdirSync(directory, { recursive: true })
  const openssl = process.env.OPENSSL_PATH || (existsSync('C:/Program Files/Git/usr/bin/openssl.exe') ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl')
  const key = resolve(directory, 'test-key.pem'), cert = resolve(directory, 'test-cert.pem')
  // Ephemeral test certificate only; never install into the OS trust store.
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore', windowsHide: true })
  const app = express()
  app.use('/api', (req, res) => {
    if (failure(req.originalUrl)) return res.status(503).json({ message: 'The service is temporarily unavailable. Please try again.' })
    // Preserve cookies, Origin and Sec-Fetch-Site. No synthetic browser cookie jar.
    const upstream = request(new URL(req.originalUrl, backend), { method: req.method, headers: { ...req.headers, host: new URL(backend).host, 'x-forwarded-for': req.socket.remoteAddress, 'x-forwarded-proto': 'https' } }, response => {
      res.writeHead(response.statusCode, response.headers); response.pipe(res)
    })
    upstream.on('error', () => { if (!res.headersSent) res.status(502).json({ message: 'Backend unavailable.' }); else res.destroy() })
    req.pipe(upstream)
  })
  app.use(express.static(resolve('dist')))
  app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')))
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, app)
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(5183, '127.0.0.1', resolve) })
  return { origin: 'https://127.0.0.1:5183', async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } }
}
