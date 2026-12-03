import { reactive } from 'vue'

export interface Settings {
  adminPath: string
  apiPath: string
  locale: 'en' | 'th'
  /** `admin.brand` from the config. */
  brand: {
    name?: string
    logo?: string
    color?: string
    font?: { family: string; stylesheet?: string; origins?: readonly string[] }
    favicon?: string
  }
  /** `admin.messages` from the config: its own texts by language (ADR-0078). */
  messages?: Partial<Record<'en' | 'th', Record<string, string>>>
  /** The public site for the "View site" link; empty when unknown. */
  siteURL: string
  /** Studio mode (ADR-0074): the page framing the admin, at this origin (see `lib/studio.ts`). */
  studio?: { origin: string }
}

/** Injected by the server as <meta name="easy-cms">. Falls back to defaults for `vite dev`. */
export function readSettings(): Settings {
  const defaults: Settings = {
    adminPath: '/admin',
    apiPath: '/api/cms',
    locale: 'en',
    brand: {},
    siteURL: '',
  }
  const content = document.querySelector('meta[name="easy-cms"]')?.getAttribute('content')
  if (!content) return defaults
  try {
    return { ...defaults, ...(JSON.parse(content) as Partial<Settings>) }
  } catch {
    return defaults
  }
}

/** Reactive: the admin schema may bring a newer brand (Studio changes the config live). */
export const settings = reactive(readSettings())
