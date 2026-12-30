import http from 'http'
import https from 'https'
import net from 'net'
import tls from 'tls'
import { SocksClient } from 'socks'
import type { ParsedProxy, ProxyTestResult } from '../../shared/types'

/**
 * Parses common proxy string formats:
 * - http://user:pass@host:port
 * - https://host:port
 * - socks5://user:pass@host:port
 * - host:port:user:pass
 * - host:port
 */
export function parseProxyString(raw: string): ParsedProxy | null {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null

  let protocol: ParsedProxy['protocol'] = 'http'
  let rest = trimmed

  const protoMatch = trimmed.match(/^(https?|socks5h?):\/\//i)
  if (protoMatch) {
    const p = protoMatch[1].toLowerCase()
    protocol = p.startsWith('socks') ? 'socks5' : (p as 'http' | 'https')
    rest = trimmed.slice(protoMatch[0].length)
  }

  let username: string | undefined
  let password: string | undefined
  let hostPort = rest

  // Handle user:pass@host:port
  const atIdx = rest.lastIndexOf('@')
  if (atIdx !== -1) {
    const authPart = rest.slice(0, atIdx)
    hostPort = rest.slice(atIdx + 1).replace(/\/.*$/, '')
    const colonIdx = authPart.indexOf(':')
    if (colonIdx !== -1) {
      username = decodeURIComponent(authPart.slice(0, colonIdx))
      password = decodeURIComponent(authPart.slice(colonIdx + 1))
    } else {
      username = decodeURIComponent(authPart)
    }
  } else {
    // Handle host:port:user:pass or host:port
    hostPort = rest.replace(/\/.*$/, '')
    const parts = hostPort.split(':')
    if (parts.length === 4) {
      const [h, p, u, pw] = parts
      const portNum = Number.parseInt(p, 10)
      if (!h || !Number.isFinite(portNum) || portNum < 1 || portNum > 65535) return null
      return {
        protocol,
        host: h,
        port: portNum,
        username: u,
        password: pw,
        display: `${protocol}://${h}:${portNum} (auth)`
      }
    }
  }

  const lastColon = hostPort.lastIndexOf(':')
  if (lastColon === -1) return null
  const host = hostPort.slice(0, lastColon).replace(/^\[|\]$/g, '').trim()
  const portNum = Number.parseInt(hostPort.slice(lastColon + 1), 10)
  if (!host || !Number.isFinite(portNum) || portNum < 1 || portNum > 65535) return null

  return {
    protocol,
    host,
    port: portNum,
    username,
    password,
    display: `${protocol}://${host}:${portNum}${username ? ' (auth)' : ''}`
  }
}

export interface LocalProxyRelay {
  localPort: number
  proxyUrl: string
  close: () => Promise<void>
}

/**
 * Starts a local HTTP/CONNECT proxy relay on 127.0.0.1 that forwards traffic
 * through an upstream HTTP/HTTPS/SOCKS5 proxy with optional username/password.
 * This prevents Chrome from showing interactive proxy authentication dialogs.
 */
export async function startLocalProxyRelay(rawProxy: string): Promise<LocalProxyRelay> {
  const proxy = parseProxyString(rawProxy)
  if (!proxy) {
    throw new Error('Định dạng proxy không hợp lệ')
  }

  const authHeader =
    proxy.username !== undefined
      ? `Basic ${Buffer.from(`${proxy.username}:${proxy.password || ''}`).toString('base64')}`
      : undefined

  const connectUpstreamSocket = async (targetHost: string, targetPort: number): Promise<net.Socket> => {
    if (proxy.protocol === 'socks5') {
      const { socket } = await SocksClient.createConnection({
        proxy: {
          host: proxy.host,
          port: proxy.port,
          type: 5,
          userId: proxy.username,
          password: proxy.password
        },
        command: 'connect',
        destination: {
          host: targetHost,
          port: targetPort
        },
        timeout: 15_000
      })
      return socket
    }

    // HTTP or HTTPS upstream tunnel via CONNECT
    return new Promise((resolve, reject) => {
      const reqHeaders: Record<string, string> = {
        Host: `${targetHost}:${targetPort}`
      }
      if (authHeader) reqHeaders['Proxy-Authorization'] = authHeader

      const client = proxy.protocol === 'https' ? https : http
      const upstreamReq = client.request({
        host: proxy.host,
        port: proxy.port,
        method: 'CONNECT',
        path: `${targetHost}:${targetPort}`,
        headers: reqHeaders,
        timeout: 15_000
      })

      upstreamReq.on('connect', (res, socket) => {
        if (res.statusCode === 200) {
          resolve(socket)
        } else {
          socket.destroy()
          reject(new Error(`Proxy CONNECT failed with status ${res.statusCode}`))
        }
      })
      upstreamReq.on('timeout', () => {
        upstreamReq.destroy(new Error('Proxy CONNECT timeout'))
      })
      upstreamReq.on('error', reject)
      upstreamReq.end()
    })
  }

  const server = http.createServer(async (req, res) => {
    try {
      const targetUrl = new URL(req.url || '')
      const targetHost = targetUrl.hostname
      const targetPort = Number(targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80))

      if (proxy.protocol === 'socks5') {
        const socket = await connectUpstreamSocket(targetHost, targetPort)
        const forwardReq = http.request(
          {
            hostname: targetHost,
            port: targetPort,
            path: `${targetUrl.pathname}${targetUrl.search}`,
            method: req.method,
            headers: req.headers,
            createConnection: () => socket
          },
          (upstreamRes) => {
            res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
            upstreamRes.pipe(res)
          }
        )
        forwardReq.on('error', (err) => {
          if (!res.headersSent) res.writeHead(502)
          res.end(String(err.message || err))
        })
        req.pipe(forwardReq)
        return
      }

      // HTTP / HTTPS upstream forward
      const headers = { ...req.headers }
      if (authHeader) headers['proxy-authorization'] = authHeader
      const client = proxy.protocol === 'https' ? https : http
      const forwardReq = client.request(
        {
          host: proxy.host,
          port: proxy.port,
          method: req.method,
          path: req.url,
          headers,
          timeout: 20_000
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
          upstreamRes.pipe(res)
        }
      )
      forwardReq.on('error', (err) => {
        if (!res.headersSent) res.writeHead(502)
        res.end(String(err.message || err))
      })
      req.pipe(forwardReq)
    } catch (err) {
      if (!res.headersSent) res.writeHead(502)
      res.end(err instanceof Error ? err.message : String(err))
    }
  })

  server.on('connect', async (req, clientSocket, head) => {
    try {
      const [host, portStr] = (req.url || '').split(':')
      const port = Number.parseInt(portStr || '443', 10)
      if (!host || !Number.isFinite(port)) {
        clientSocket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
        clientSocket.destroy()
        return
      }

      const upstreamSocket = await connectUpstreamSocket(host, port)
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head && head.length > 0) upstreamSocket.write(head)
      upstreamSocket.pipe(clientSocket)
      clientSocket.pipe(upstreamSocket)

      const cleanup = () => {
        if (!clientSocket.destroyed) clientSocket.destroy()
        if (!upstreamSocket.destroyed) upstreamSocket.destroy()
      }
      clientSocket.on('error', cleanup)
      upstreamSocket.on('error', cleanup)
    } catch {
      if (!clientSocket.destroyed) {
        clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n')
        clientSocket.destroy()
      }
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => resolve())
    server.on('error', reject)
  })

  const addr = server.address()
  if (!addr || typeof addr === 'string') {
    throw new Error('Không thể khởi tạo cổng proxy nội bộ')
  }

  return {
    localPort: addr.port,
    proxyUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
  }
}

/**
 * Tests a proxy string (or direct connection if empty) by requesting api.ipify.org
 * and measuring round-trip latency.
 */
export async function testProxyConnection(rawProxy: string): Promise<ProxyTestResult> {
  const startedAt = Date.now()
  let relay: LocalProxyRelay | null = null

  try {
    const trimmed = (rawProxy || '').trim()
    if (trimmed) {
      if (!parseProxyString(trimmed)) {
        return { ok: false, error: 'Định dạng proxy không hợp lệ (dùng http://user:pass@host:port, host:port:user:pass hoặc socks5://...)' }
      }
      relay = await startLocalProxyRelay(trimmed)
    }

    const body = await new Promise<string>((resolve, reject) => {
      if (!relay) {
        const req = https.get('https://api.ipify.org?format=json', { timeout: 12_000 }, (res) => {
          let data = ''
          res.on('data', (chunk) => (data += chunk))
          res.on('end', () => resolve(data))
        })
        req.on('timeout', () => req.destroy(new Error('Hết thời gian kết nối')))
        req.on('error', reject)
        return
      }

      // Tunnel HTTPS via our local relay
      const connectReq = http.request({
        host: '127.0.0.1',
        port: relay.localPort,
        method: 'CONNECT',
        path: 'api.ipify.org:443',
        timeout: 15_000
      })

      connectReq.on('connect', (res, socket) => {
        if (res.statusCode !== 200) {
          socket.destroy()
          reject(new Error(`Không thể kết nối qua proxy (HTTP ${res.statusCode})`))
          return
        }
        const tlsSocket = tls.connect({ socket, servername: 'api.ipify.org' }, () => {
          tlsSocket.write('GET /?format=json HTTP/1.1\r\nHost: api.ipify.org\r\nConnection: close\r\n\r\n')
        })
        let raw = ''
        tlsSocket.on('data', (c) => (raw += c.toString('utf8')))
        tlsSocket.on('end', () => {
          const splitIdx = raw.indexOf('\r\n\r\n')
          resolve(splitIdx !== -1 ? raw.slice(splitIdx + 4) : raw)
        })
        tlsSocket.on('error', reject)
      })
      connectReq.on('timeout', () => connectReq.destroy(new Error('Proxy quá thời gian phản hồi')))
      connectReq.on('error', reject)
      connectReq.end()
    })

    const latencyMs = Date.now() - startedAt
    const json = JSON.parse(body.trim()) as { ip?: string }
    if (!json.ip) {
      return { ok: false, latencyMs, error: 'Không nhận được IP trả về từ api.ipify.org' }
    }
    return { ok: true, ip: json.ip, latencyMs }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (relay) await relay.close().catch(() => {})
  }
}
