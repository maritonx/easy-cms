import type { AuthProviderProfile } from './providers.js'

// Roles from the identity provider's groups (#164, ADR-0083): which group gives which role, and
// what a sign-in gets. The rules themselves (config or admin) are in sign-in-rules.ts.

/** People in `group` get `role`. */
export interface ProviderGroupRole {
  /** As the provider sends it: Entra ID sends the group's Object ID, others its name. */
  readonly group: string
  readonly role: string
  /** What the group is called, where `group` is an id nobody can read. */
  readonly name?: string
}

/** Who gets which role from one provider's groups, set again each time they sign in. */
export interface ProviderRoleRule {
  /** The first one the person is in decides, so put the role that matters most first. */
  readonly groups: readonly ProviderGroupRole[]
  /** For people in none of `groups`. Without it they can't sign in. Never `admin`. */
  readonly default?: string
}

/** Why a sign-in gets no role: in none of the groups, or the provider didn't send them (all). */
export type NoRoleReason = 'no-group' | 'groups-missing' | 'groups-overage'

export type RoleDecision =
  | { readonly role: string; readonly group: string | null }
  | { readonly refused: NoRoleReason }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The form groups are compared in: ids in any case, names exactly. */
export function groupKey(group: string): string {
  const value = group.trim()
  return UUID.test(value) ? value.toLowerCase() : value
}

/**
 * The role a sign-in gets. Groups the provider didn't send, or only said there are too many of,
 * are not "no groups": guessing would lock out or let in the wrong people.
 */
export function roleFromGroups(rule: ProviderRoleRule, profile: AuthProviderProfile): RoleDecision {
  if (profile.groupsTruncated) return { refused: 'groups-overage' }
  if (!profile.groups) return { refused: 'groups-missing' }
  const groups = new Set(profile.groups.map(groupKey))
  const match = rule.groups.find((g) => groups.has(groupKey(g.group)))
  if (match) return { role: match.role, group: match.group }
  return rule.default !== undefined ? { role: rule.default, group: null } : { refused: 'no-group' }
}

export function sameRoleRule(a: ProviderRoleRule | null, b: ProviderRoleRule | null): boolean {
  if (!a || !b) return a === b
  const text = (r: ProviderRoleRule) =>
    JSON.stringify([
      r.default ?? null,
      r.groups.map((g) => [groupKey(g.group), g.role, g.name ?? '']),
    ])
  return text(a) === text(b)
}
