/**
 * Signing in to the admin with an outside account (`auth.providers`): Google, Microsoft, GitHub
 * or any OpenID Connect provider. `@easy-cms/auth-oauth` makes these; Easy CMS runs the rest
 * (the redirect, matching users, sessions).
 */

/** Values bound to one sign-in, checked when the browser comes back. */
export interface AuthProviderRequest {
  /** Where the provider sends the browser back: `<serverURL><api>/auth/<id>/callback`. */
  readonly redirectUri: string
  readonly state: string
  /** For PKCE: the provider gets its S256 challenge. */
  readonly codeVerifier: string
  /** For OpenID Connect: must come back in the ID token. */
  readonly nonce: string
  /** On `callback`: roles come from groups, so the provider should look for them everywhere. */
  readonly groups?: boolean
  /**
   * On `authorizationURL`: the person proves again that it is them, so the provider should ask
   * them to sign in rather than remember them.
   */
  readonly again?: boolean
}

/** Who signed in, as the provider says. */
export interface AuthProviderProfile {
  /** The provider's stable id for the account (`sub`). */
  readonly subject: string
  readonly email: string | null
  /** The provider vouches for the email. Only verified emails are matched to users. */
  readonly emailVerified: boolean
  readonly name?: string | undefined
  /**
   * The groups the account is in, for `auth.providerRoles`: `[]` when it is in none, left out
   * when the provider didn't say.
   */
  readonly groups?: readonly string[] | undefined
  /** The account is in more groups than the provider sends (Entra ID: over 200). */
  readonly groupsTruncated?: boolean | undefined
  /** They signed in with more than one factor, as far as the provider says. */
  readonly mfa?: boolean | undefined
}

export interface AuthProvider {
  /** In URLs and stored identities, e.g. `google`: lowercase letters, digits and `-`. */
  readonly id: string
  /**
   * The adapter interface it is written for (`ADAPTER_API_VERSION`); Easy CMS refuses another.
   * Leave it out to skip the check.
   */
  readonly apiVersion?: number
  /** On the sign-in button, e.g. `Google`. */
  readonly name: string
  /** The button's icon in the admin. Default `key`. */
  readonly icon?: 'google' | 'microsoft' | 'github' | 'key'
  /** The provider's page to send the browser to. */
  authorizationURL(request: AuthProviderRequest): Promise<URL>
  /**
   * After the browser comes back to `redirectUri` (`url`, with its query): checks the response
   * and exchanges the code. Throws when anything does not check out.
   */
  callback(request: AuthProviderRequest & { readonly url: URL }): Promise<AuthProviderProfile>
  /** For Settings → SSO: what it connects to, never secrets. */
  describe?(): Readonly<Record<string, string>>
  /**
   * Signs staff who have an account in by their verified email the first time, without linking
   * the provider from their account page. Only for a provider whose emails your organization
   * controls (e.g. its Google Workspace). Default `false`; site members are always matched.
   */
  readonly linkByEmail?: boolean
  /**
   * How it takes part in `auth.totp.requiredRoles`. `true`: it always asks for a second factor
   * (your organization's rules there say so). `'claims'`: it says so at each sign-in
   * (`AuthProviderProfile.mfa`), and people whose role must use an app don't get in without.
   * Left out: nothing is known, and the server's log says so.
   */
  readonly mfa?: true | 'claims'
  /** It can say which groups people are in, so `auth.providerRoles` works with it. */
  readonly groups?: boolean
}
