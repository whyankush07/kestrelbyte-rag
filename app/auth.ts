import { randomBytes } from "node:crypto";
import * as oidc from "openid-client";
import { type Policy, userForEmail } from "../rag/access.ts";
import type { User } from "../rag/users.ts";

const SESSION_HOURS = 8;
const SIGN_IN_MINUTES = 10;
const MAX_ENTRIES = 1000;

export class SignInError extends Error {
  readonly code: "expired" | "unverified" | "no_access" | "failed";
  constructor(code: SignInError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const newId = () => randomBytes(32).toString("base64url");

/** Entries that disappear by themselves. */
class Expiring<T> {
  readonly #entries = new Map<string, { value: T; expires: number }>();
  readonly #ms: number;
  constructor(minutes: number) {
    this.#ms = minutes * 60_000;
  }
  add(value: T): string {
    for (const [id, { expires }] of this.#entries) if (expires < Date.now()) this.#entries.delete(id);
    if (this.#entries.size >= MAX_ENTRIES) this.#entries.delete(this.#entries.keys().next().value!);
    const id = newId();
    this.#entries.set(id, { value, expires: Date.now() + this.#ms });
    return id;
  }
  get(id: string | undefined): T | undefined {
    const entry = id ? this.#entries.get(id) : undefined;
    return entry && entry.expires >= Date.now() ? entry.value : undefined;
  }
  take(id: string | undefined): T | undefined {
    const value = this.get(id);
    if (id) this.#entries.delete(id);
    return value;
  }
}

const isLocal = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

/** Settings for OAuth sign-in, or null for test users on this computer. */
export function oauthSettings(appUrl: URL, env: Record<string, string | undefined> = process.env) {
  const names = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET"] as const;
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length === names.length) {
    if (!isLocal(appUrl)) throw new Error("Set up OAuth sign-in before using an APP_URL other than localhost");
    return null;
  }
  if (missing.length) throw new Error(`Sign-in isn't fully set up. Missing: ${missing.join(", ")}`);
  const issuer = new URL(env.OIDC_ISSUER!.trim());
  if (issuer.protocol !== "https:" && !isLocal(issuer)) throw new Error("OIDC_ISSUER must start with https://");
  if (appUrl.protocol !== "https:" && !isLocal(appUrl)) throw new Error("APP_URL must start with https://");
  return { issuer, clientId: env.OIDC_CLIENT_ID!.trim(), clientSecret: env.OIDC_CLIENT_SECRET!.trim() };
}

/** Sign-in with any OpenID Connect provider, such as Google or Okta. Access comes from config/access.yaml. */
export function createAuth(appUrl: URL, policy: Policy, settings: ReturnType<typeof oauthSettings>) {
  const sessions = new Expiring<User>(SESSION_HOURS * 60);
  const started = new Expiring<{ verifier: string; state: string; nonce: string }>(SIGN_IN_MINUTES);
  const redirectUri = new URL("/callback", appUrl).href;

  let found: Promise<oidc.Configuration> | undefined;
  const provider = () => {
    if (!settings) throw new SignInError("failed", "Sign-in isn't set up");
    const { issuer, clientId, clientSecret } = settings;
    const options = issuer.protocol === "http:" ? { execute: [oidc.allowInsecureRequests] } : undefined; // localhost only
    return (found ??= oidc.discovery(issuer, clientId, clientSecret, undefined, options).catch((e) => {
      found = undefined; // try again next time
      throw e;
    }));
  };

  const secure = appUrl.protocol === "https:" ? "; Secure" : "";
  const cookie = (name: string, value: string, seconds: number) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
  const readCookie = (header: string | undefined, name: string) =>
    header?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

  const signIn = (user: User) => cookie("session", sessions.add(user), SESSION_HOURS * 3600);

  return {
    enabled: settings !== null,
    user: (cookies: string | undefined) => sessions.get(readCookie(cookies, "session")),
    async start(): Promise<{ url: string; cookie: string }> {
      const config = await provider();
      const verifier = oidc.randomPKCECodeVerifier();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri, scope: "openid email", state, nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256",
      });
      return { url: url.href, cookie: cookie("sign_in", started.add({ verifier, state, nonce }), SIGN_IN_MINUTES * 60) };
    },
    async finish(requestUrl: string, cookies: string | undefined): Promise<string[]> {
      const attempt = started.take(readCookie(cookies, "sign_in")); // works once
      if (!attempt) throw new SignInError("expired", "This sign-in has expired");
      const { search } = new URL(requestUrl, appUrl);
      const tokens = await oidc.authorizationCodeGrant(await provider(), new URL(redirectUri + search), {
        pkceCodeVerifier: attempt.verifier, expectedState: attempt.state, expectedNonce: attempt.nonce, idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (typeof claims?.email !== "string" || claims.email_verified !== true) {
        throw new SignInError("unverified", "The account has no verified email address");
      }
      const user = userForEmail(claims.email, policy);
      if (!user) throw new SignInError("no_access", "This person isn't in config/access.yaml");
      return [signIn(user), cookie("sign_in", "", 0)];
    },
    signOut(cookies: string | undefined): string {
      sessions.take(readCookie(cookies, "session"));
      return cookie("session", "", 0);
    },
  };
}
