// Mints long-lived local-only anon / service_role JWTs (HS256) for the local stack.
import { createHmac } from "node:crypto";
const secret = process.argv[2];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (payload) => {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  return `${head}.${body}.${createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url")}`;
};
const iat = Math.floor(Date.now() / 1000), exp = iat + 10 * 365 * 24 * 3600;
console.log(`NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${sign({ role: "anon", iss: "local-stack", iat, exp })}
SUPABASE_SECRET_KEY=${sign({ role: "service_role", iss: "local-stack", iat, exp })}
NEXT_PUBLIC_APP_URL=http://localhost:3000`);
