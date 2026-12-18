import { test } from 'node:test'
import assert from 'node:assert/strict'
import configure from '../vite.config.js'

test('production requires a same-origin API while local development keeps its proxy', () => {
  const previous = process.env.VITE_API_URL
  try {
    process.env.VITE_API_URL = 'https://unrelated-backend.example/api'
    assert.throws(() => configure({ mode: 'production' }), /must be \/api/)
    assert.deepEqual(configure({ mode: 'development' }).server.proxy['/api'], { target: 'http://127.0.0.1:5000', proxyTimeout: 45000 })
    process.env.VITE_API_URL = '/api'
    assert.doesNotThrow(() => configure({ mode: 'production' }))
  } finally {
    if (previous === undefined) delete process.env.VITE_API_URL
    else process.env.VITE_API_URL = previous
  }
})


test('API destination requires an actual HTTPS Render origin and preserves SPA fallback', async () => {
  const { configure } = await import('../scripts/configure-render.mjs')
  const config = { rewrites: [{ source: '/api/:path*' }, { destination: '/index.html' }] }
  for (const invalid of [undefined, 'http://example.onrender.com', 'https://replace-with-x.onrender.com', 'https://api.onrender.com/extra']) assert.throws(() => configure(config, invalid))
  assert.equal(configure(config, 'https://sample-api.onrender.com').rewrites[0].destination, 'https://sample-api.onrender.com/api/:path*')
})
