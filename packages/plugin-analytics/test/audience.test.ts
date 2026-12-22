import type { EasyCMS } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import {
  browserOf,
  byDimension,
  countryHeaders,
  countryOf,
  deviceOf,
  localeOfLang,
  OTHER_SITES,
  osOf,
  sourceOf,
  tableName,
} from '../src/audience.js'
import { cardRows } from '../src/format.js'

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneLine:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidFacebook:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  opera:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0',
}

describe('the reader, from the user-agent', () => {
  it('tells the device', () => {
    expect(deviceOf(UA.iphoneSafari)).toBe('mobile')
    expect(deviceOf(UA.androidChrome)).toBe('mobile')
    expect(deviceOf(UA.androidTablet)).toBe('tablet')
    expect(deviceOf(UA.ipad)).toBe('tablet')
    // An iPad that says it is a Mac.
    expect(deviceOf(UA.macSafari)).toBe('desktop')
    expect(deviceOf(UA.windowsEdge)).toBe('desktop')
    expect(deviceOf('')).toBe('desktop')
  })

  it('tells the OS', () => {
    expect(osOf(UA.iphoneSafari)).toBe('ios')
    expect(osOf(UA.ipad)).toBe('ios')
    expect(osOf(UA.androidChrome)).toBe('android')
    expect(osOf(UA.macSafari)).toBe('macos')
    expect(osOf(UA.windowsEdge)).toBe('windows')
    expect(osOf(UA.linuxFirefox)).toBe('linux')
    expect(osOf('curl/8')).toBe('other')
  })

  it('tells the browser, in-app browsers first', () => {
    expect(browserOf(UA.iphoneSafari)).toBe('safari')
    expect(browserOf(UA.iphoneLine)).toBe('line')
    expect(browserOf(UA.androidFacebook)).toBe('facebook')
    expect(browserOf(UA.androidChrome)).toBe('chrome')
    expect(browserOf(UA.iphoneChrome)).toBe('chrome')
    expect(browserOf(UA.samsung)).toBe('samsung')
    expect(browserOf(UA.windowsEdge)).toBe('edge')
    expect(browserOf(UA.opera)).toBe('opera')
    expect(browserOf(UA.linuxFirefox)).toBe('firefox')
    expect(browserOf('curl/8')).toBe('other')
  })
})

describe('the country', () => {
  const headers = new Headers({ 'cf-ipcountry': 'th', 'x-vercel-ip-country': 'JP' })
  const names = ['cf-ipcountry', 'cloudfront-viewer-country']

  it('reads a CDN header, only when the IP is known (a proxy we trust)', () => {
    expect(countryOf(headers, names, true)).toBe('TH')
    expect(countryOf(headers, names, false)).toBe('unknown')
    expect(countryOf(headers, ['x-vercel-ip-country'], true)).toBe('JP')
  })

  it("drops what isn't a country", () => {
    for (const value of ['XX', 'T1', 'Thailand', '1', ''])
      expect(countryOf(new Headers({ 'cf-ipcountry': value }), names, true)).toBe('unknown')
  })

  it('takes the headers from views.countryHeader', () => {
    expect(countryHeaders('X-Country')).toEqual(['x-country'])
    expect(countryHeaders(['A', 'b'])).toEqual(['a', 'b'])
    expect(countryHeaders(undefined)).toContain('cf-ipcountry')
  })
})

describe('the source of an entry', () => {
  it('names known sites, and drops www.', () => {
    expect(sourceOf('www.google.co.th', undefined)).toBe('google')
    expect(sourceOf('google.com', undefined)).toBe('google')
    expect(sourceOf('l.facebook.com', undefined)).toBe('facebook')
    expect(sourceOf('lm.facebook.com', undefined)).toBe('facebook')
    expect(sourceOf('t.co', undefined)).toBe('x')
    expect(sourceOf('line.me', undefined)).toBe('line')
    expect(sourceOf('com.google.android.gm', undefined)).toBe('google')
    expect(sourceOf('www.Blog.Example.com', undefined)).toBe('blog.example.com')
  })

  it('takes utm_source first, by its known name', () => {
    expect(sourceOf('www.google.com', 'Newsletter')).toBe('newsletter')
    expect(sourceOf('', 'fb')).toBe('facebook')
    expect(sourceOf('', 'LINE_OA')).toBe('line')
  })

  it('is direct without a referrer, or with one that is not a host name', () => {
    expect(sourceOf('', '')).toBe('direct')
    expect(sourceOf(undefined, undefined)).toBe('direct')
    expect(sourceOf('<script>', undefined)).toBe('direct')
    expect(sourceOf('localhost', undefined)).toBe('direct')
    expect(sourceOf(`${'a'.repeat(100)}.com`, undefined)).toBe('direct')
    expect(sourceOf('x.com', 'a b')).toBe('x')
  })
})

describe('the cards', () => {
  it('groups hosts with fewer than 3 entries as other sites, but not known ones', () => {
    const sums = [
      { dimension: 'referrer', value: 'google', views: 1, uniques: 1 },
      { dimension: 'referrer', value: 'spam.example', views: 2, uniques: 2 },
      { dimension: 'referrer', value: 'blog.example', views: 3, uniques: 2 },
      { dimension: 'device', value: 'mobile', views: 4, uniques: 3 },
      { dimension: 'nonsense', value: 'x', views: 4, uniques: 3 },
    ]
    const d = byDimension(sums)
    expect(d.referrer.map((v) => v.value)).toEqual(['blog.example', OTHER_SITES, 'google'])
    expect(d.device).toEqual([{ value: 'mobile', views: 4, uniques: 3 }])
    expect(byDimension(sums, true).referrer.map((v) => v.value)).toContain('spam.example')
  })

  it('shows the largest 8, then the rest in one row', () => {
    const values = Array.from({ length: 11 }, (_, i) => ({
      value: `v${i}`,
      views: 20 - i,
      uniques: i + 1,
    }))
    values.push({ value: 'other', views: 5, uniques: 5 })
    const { rows, total } = cardRows(values, 'uniques', new Set(['other']))
    expect(total).toBe(71)
    expect(rows.map((r) => r.value).slice(0, 2)).toEqual(['v10', 'v9'])
    expect(rows).toHaveLength(9)
    expect(rows.at(-1)).toEqual({ value: '', n: 1 + 2 + 3 + 5, rest: true })
    expect(cardRows([], 'views', new Set())).toEqual({ rows: [], total: 0 })
  })

  it("finds the CMS locale of a page's <html lang>", () => {
    expect(localeOfLang('th-TH', ['en', 'th'])).toBe('th')
    expect(localeOfLang('EN', ['en', 'th'])).toBe('en')
    expect(localeOfLang('pt-BR', ['pt-BR', 'pt-PT'])).toBe('pt-BR')
    // Two locales of the language: neither is sure.
    expect(localeOfLang('pt', ['pt-BR', 'pt-PT'])).toBe('')
    expect(localeOfLang('fr', ['en'])).toBe('')
    expect(localeOfLang(42, ['en'])).toBe('')
    expect(localeOfLang('th', [])).toBe('')
  })
})

describe('tableName', () => {
  it('names the schema only when the config has one', () => {
    const cms = (db: object) => ({ db }) as unknown as EasyCMS
    expect(tableName(cms({}), 'analytics_views')).toBe('"ecms_analytics_views"')
    expect(tableName(cms({ tablePrefix: 'x_', tableSchema: 'easy_cms' }), 'analytics_views')).toBe(
      '"easy_cms"."x_analytics_views"',
    )
  })
})
