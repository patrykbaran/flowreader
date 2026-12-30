import { afterEach, describe, expect, it, vi } from 'vitest'
import { b64, cleanUrl, Room, unb64 } from '../../src/data/link'

describe('link', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('accepts only Firebase database addresses', () => {
    expect(cleanUrl(' https://abc-default-rtdb.europe-west1.firebasedatabase.app/ ')).toBe('https://abc-default-rtdb.europe-west1.firebasedatabase.app')
    expect(cleanUrl('abc.firebaseio.com')).toBe('https://abc.firebaseio.com')
    for (const x of ['http://abc.firebaseio.com', 'https://abc.firebaseio.com.evil.example', 'https://evil.example/abc.firebaseio.com', 'https://abc.firebaseio.com/room', 'https://u@abc.firebaseio.com', 'https://console.firebase.google.com/project/abc']) expect(cleanUrl(x)).toBe('')
  })
  it('stores only sealed values, each tied to its own place and secret', async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('fetch', async (u: string, o: RequestInit) => {
      const p = new URL(u).pathname
      if (o.method === 'PUT') { store.set(p, String(o.body)); return new Response(null, { status: 204 }) }
      return new Response(store.get(p) ?? 'null')
    })
    const url = 'https://abc.firebaseio.com', secret = b64(new Uint8Array(32).fill(7)), room = await Room.open({ url, secret })
    await room.put('p/book', { title: 'Lalka', n: 1 })
    const [[path, body]] = [...store]
    expect(path).toMatch(/^\/room\/[0-9a-f]{64}\/p\/book\.json$/); expect(body).not.toContain('Lalka'); expect(path + body).not.toContain(secret)
    expect(await room.get('p/book')).toEqual({ title: 'Lalka', n: 1 })
    await room.put('p/book', { title: 'Lalka', n: 1 }); expect(store.get(path)).not.toBe(body)
    // Moved elsewhere or changed: not accepted.
    store.set(path.replace('book', 'pos'), body); expect(await room.get('p/pos')).toBeNull()
    const b = unb64(JSON.parse(body) as string); b[20] ^= 1; store.set(path, JSON.stringify(b64(b))); expect(await room.get('p/book')).toBeNull()
    const other = await Room.open({ url, secret: b64(new Uint8Array(32).fill(8)) }); await other.put('p/book', 1)
    expect(new Set([...store.keys()].map((k) => k.split('/')[2])).size).toBe(2)
  })
})
