import { describe, expect, it } from 'vitest'
import { parseProxyString } from '../src/main/services/proxy-relay'

describe('parseProxyString', () => {
  it('parses standard http URL with auth', () => {
    expect(parseProxyString('http://user1:pass%401@1.2.3.4:8080')).toEqual({
      protocol: 'http',
      host: '1.2.3.4',
      port: 8080,
      username: 'user1',
      password: 'pass@1',
      display: 'http://1.2.3.4:8080 (auth)'
    })
  })

  it('parses socks5 URL with auth', () => {
    expect(parseProxyString('socks5://u:p@10.0.0.5:1080')?.protocol).toBe('socks5')
  })

  it('parses host:port:user:pass shorthand', () => {
    expect(parseProxyString('192.168.1.2:3128:alice:secret')).toEqual({
      protocol: 'http',
      host: '192.168.1.2',
      port: 3128,
      username: 'alice',
      password: 'secret',
      display: 'http://192.168.1.2:3128 (auth)'
    })
  })

  it('parses plain host:port without auth', () => {
    const parsed = parseProxyString('127.0.0.1:8888')
    expect(parsed?.host).toBe('127.0.0.1')
    expect(parsed?.port).toBe(8888)
    expect(parsed?.username).toBeUndefined()
  })

  it('returns null for empty or invalid input', () => {
    expect(parseProxyString('')).toBeNull()
    expect(parseProxyString('not-a-proxy')).toBeNull()
    expect(parseProxyString('1.2.3.4:99999')).toBeNull()
  })
})
