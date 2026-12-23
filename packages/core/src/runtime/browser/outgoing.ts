/**
 * `../node/outgoing.ts` for the browser build (ADR-0074): a page can't look up addresses, and
 * the browser itself decides what it may reach.
 */
export const isPrivateAddress = (_address: string): boolean => false

export const isPrivateHost = (_host: string, _allowedHosts: readonly string[]): Promise<boolean> =>
  Promise.resolve(false)

export const guardedFetch = (
  input: string | URL,
  init: RequestInit = {},
  _allowedHosts: readonly string[] = [],
): Promise<Response> => fetch(input, init)
