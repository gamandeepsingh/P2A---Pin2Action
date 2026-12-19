#!/usr/bin/env node
/**
 * After `next build`: fail if any server-only secret VALUE from .env appears in the client bundle
 * (.next/static). Prints key names only, never values.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const STATIC = ".next/static";
if (!existsSync(STATIC)) {
  console.error("check-bundle-secrets: run `next build` first");
  process.exit(2);
}
if (existsSync(".env")) process.loadEnvFile(".env");

// Public by design: anything NEXT_PUBLIC_*, the Cloudinary cloud name and API key (sent with signed uploads).
const PUBLIC =
  /^(NEXT_PUBLIC_|CLOUDINARY_CLOUD_NAME$|CLOUDINARY_API_KEY$|X_PUBLISH_MODE$|MONGODB_DB$|CLAUDE_.*MODEL$|ADMIN_ROUTE_SLUG$)/;
const secrets = Object.entries(process.env).filter(
  ([k, v]) => v && v.length >= 8 && !PUBLIC.test(k) && /(SECRET|KEY|TOKEN|PASSWORD|URI|SALT|EMAILS)/.test(k),
);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(js|mjs|css|json|html|txt)$/.test(p)) yield p;
  }
}

const leaks = new Set();
for (const file of files(STATIC)) {
  const text = readFileSync(file, "utf8");
  for (const [k, v] of secrets) if (text.includes(v)) leaks.add(`${k} in ${file}`);
}
// The admin slug isn't a secret in the crypto sense, but it must not be shipped to every visitor.
const slug = process.env.ADMIN_ROUTE_SLUG;
if (slug)
  for (const file of files(STATIC))
    if (readFileSync(file, "utf8").includes(`/${slug}`)) leaks.add(`ADMIN_ROUTE_SLUG in ${file}`);

if (leaks.size) {
  console.error(`✗ ${leaks.size} secret value(s) found in the client bundle:\n  ${[...leaks].join("\n  ")}`);
  process.exit(1);
}
console.log(`✓ checked ${secrets.length} secret values: none in ${STATIC}`);
