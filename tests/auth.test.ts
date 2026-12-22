import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createAuth, oauthSettings, SignInError } from "../app/auth.ts";
import type { Policy } from "../rag/access.ts";

const policy: Policy = { users: { "asha@kestrelbyte.example": { access: ["all", "engineering"], region: "india" } }, domains: {}, slack: {}, jira: {} };
const APP = new URL("http://localhost:3999");

// a small OpenID provider: it checks PKCE like a real one and signs its tokens
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
let issuer = "";
let challenge = "";
let claims: Record<string, unknown> = {};
const provider = createServer(async (req, res) => {
  const reply = (value: object, status = 200) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  if (req.url!.startsWith("/.well-known")) {
    return reply({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`,
      response_types_supported: ["code"], id_token_signing_alg_values_supported: ["RS256"] });
  }
  if (req.url === "/keys") return reply({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k", alg: "RS256", use: "sig" }] });
  let body = "";
  for await (const part of req) body += part;
  const verifier = new URLSearchParams(body).get("code_verifier") ?? "";
  if (createHash("sha256").update(verifier).digest("base64url") !== challenge) return reply({ error: "invalid_grant" }, 400);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", kid: "k" })}.${encode({ iss: issuer, aud: "app", sub: "1", iat: now, exp: now + 60, ...claims })}`;
  reply({ access_token: "t", token_type: "Bearer", id_token: `${unsigned}.${sign("sha256", Buffer.from(unsigned), privateKey).toString("base64url")}` });
});
before(async () => {
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
after(() => { provider.closeAllConnections(); provider.close(); });

const env = () => ({ OIDC_ISSUER: issuer, OIDC_CLIENT_ID: "app", OIDC_CLIENT_SECRET: "test-only" });
const pair = (cookie: string) => cookie.split(";")[0];

async function begin(email: object) {
  const auth = createAuth(APP, policy, oauthSettings(APP, env()));
  const { url, cookie } = await auth.start();
  const query = new URL(url).searchParams;
  challenge = query.get("code_challenge")!;
  claims = { nonce: query.get("nonce"), ...email };
  return { auth, cookie: pair(cookie), callback: `/callback?code=c&state=${query.get("state")}` };
}
const asha = { email: "asha@kestrelbyte.example", email_verified: true };
const fails = (code: string) => (e: unknown) => e instanceof SignInError && e.code === code;

test("signs in, and out", async () => {
  const { auth, cookie, callback } = await begin(asha);
  const [session] = await auth.finish(callback, cookie);
  assert.match(session, /HttpOnly; SameSite=Lax/);
  assert.deepEqual(auth.user(pair(session)), { name: asha.email, access: ["all", "engineering"], region: "india" });
  await assert.rejects(auth.finish(callback, cookie), fails("expired")); // works once
  auth.signOut(pair(session));
  assert.equal(auth.user(pair(session)), undefined);
});
test("refuses someone who isn't on the list", async () => {
  const { auth, cookie, callback } = await begin({ ...asha, email: "eve@gmail.com" });
  await assert.rejects(auth.finish(callback, cookie), fails("no_access"));
});
test("refuses an unverified address", async () => {
  const { auth, cookie, callback } = await begin({ ...asha, email_verified: false });
  await assert.rejects(auth.finish(callback, cookie), fails("unverified"));
});
test("refuses a sign-in started in another browser", async () => {
  const { auth, callback } = await begin(asha);
  await assert.rejects(auth.finish(callback, undefined), fails("expired"));
});
test("refuses a changed state or nonce", async () => {
  const first = await begin(asha);
  await assert.rejects(first.auth.finish("/callback?code=c&state=wrong", first.cookie));
  const second = await begin({ ...asha, nonce: "wrong" });
  await assert.rejects(second.auth.finish(second.callback, second.cookie));
});
test("refuses unsafe settings", () => {
  assert.equal(oauthSettings(APP, {}), null);
  assert.throws(() => oauthSettings(new URL("https://chat.example"), {}));
  assert.throws(() => oauthSettings(APP, { OIDC_ISSUER: issuer }));
  assert.throws(() => oauthSettings(APP, { ...env(), OIDC_ISSUER: "http://login.example" }));
});
