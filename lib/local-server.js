import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import api from '../api/wallet.js'

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/logo.png', ['logo.png', 'image/png']],
  ['/wallet-badge.svg', ['wallet-badge.svg', 'image/svg+xml']]
])

const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1')
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/api/wallet') {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 8192) {
          res.writeHead(413).end()
          return
        }
        chunks.push(chunk)
      }
      const response = await api.fetch(new Request(url, {
        method: req.method, headers: req.headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)
      }))
      res.writeHead(response.status, Object.fromEntries(response.headers))
      Readable.fromWeb(response.body).pipe(res)
      return
    }
    const asset = assets.get(url.pathname)
    if (!asset || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end()
      return
    }
    const content = await readFile(new URL('../public/' + asset[0], import.meta.url))
    res.writeHead(200, {
      'Content-Type': asset[1], 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'
    }).end(req.method === 'HEAD' ? undefined : content)
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end()
  }
}).listen(port, host, () => console.log('Loyalty prototype running at http://' + host + ':' + port))
