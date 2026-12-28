export function serve(req, res, assets) {
  const item = assets.get(req.url.split('?')[0])
  if (!item) return res.writeHead(404).end()
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
  const { type, bytes } = item
  const size = bytes.length
  res.setHeader('Content-Type', type)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; media-src 'self' blob: data:; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
  let from = 0, to = size - 1
  const range = req.headers.range
  if (range && req.method === 'GET') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    const invalid = () => res.writeHead(416, {'Content-Range':'bytes */'+size}).end()
    if (!match || (!match[1] && !match[2])) return invalid()
    if (!match[1]) from = Math.max(0, size - Number(match[2]))
    else {
      from = Number(match[1])
      if (match[2]) to = Math.min(to, Number(match[2]))
    }
    if (from > to || from >= size) return invalid()
    res.statusCode = 206
    res.setHeader('Content-Range', 'bytes ' + from + '-' + to + '/' + size)
  }
  res.setHeader('Content-Length', to - from + 1)
  res.end(req.method === 'HEAD' ? undefined : bytes.subarray(from, to+1))
}
