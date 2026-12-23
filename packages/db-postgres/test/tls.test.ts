import { afterEach, describe, expect, it, vi } from 'vitest'
import { tlsProblem } from '../src/tls.js'

afterEach(() => vi.unstubAllEnvs())

const at = (host: string, query = '') => `postgres://u:p@${host}/db${query}`

describe('tlsProblem', () => {
  it('names a public database reached without TLS', () => {
    expect(tlsProblem(at('db.example.com'))).toContain('db.example.com is not encrypted')
    expect(tlsProblem(at('203.0.113.9:5432'))).toContain('not encrypted')
    expect(tlsProblem(at('db.example.com'))).not.toContain('u:p')
  })

  it('names one whose certificate isn’t checked', () => {
    for (const mode of ['require', 'prefer', 'allow'])
      expect(tlsProblem(at('db.example.com', `?sslmode=${mode}`)), mode).toContain('certificate')
    expect(tlsProblem(at('db.example.com'), 'require')).toContain('certificate')
    expect(tlsProblem(at('db.example.com'), { rejectUnauthorized: false })).toContain('certificate')
    vi.stubEnv('PGSSL', 'require')
    expect(tlsProblem(at('db.example.com'))).toContain('certificate')
  })

  it('is fine with a checked certificate, or TLS turned off on purpose', () => {
    for (const query of ['?sslmode=verify-full', '?sslrootcert=system', '?sslmode=disable'])
      expect(tlsProblem(at('db.example.com', query)), query).toBeUndefined()
    for (const ssl of [true, false, 'verify-full', { ca: 'x' }])
      expect(tlsProblem(at('db.example.com', '?sslmode=require'), ssl)).toBeUndefined()
  })

  it('says nothing about a database nearby', () => {
    for (const host of [
      'localhost:5432',
      '127.0.0.1',
      '[::1]:5432',
      'db',
      '10.0.0.5',
      '172.20.0.2',
      'pg.railway.internal',
      '%2Fvar%2Frun%2Fpostgresql',
    ])
      expect(tlsProblem(at(host)), host).toBeUndefined()
    expect(tlsProblem('not a url')).toBeUndefined()
  })
})
