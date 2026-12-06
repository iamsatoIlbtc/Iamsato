import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * In-process Postgres (PGlite) with a stub of Supabase's `auth` schema and roles, so the real
 * migrations and RLS policies can be executed and attacked in tests without a Supabase project.
 * Differences from Supabase: no GoTrue, no realtime, no storage. Policies and grants are the real ones.
 */
const AUTH_STUB = `
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public, auth to anon, authenticated, service_role;
`;

/**
 * Supabase's default privileges: every new public table is granted to the API roles. They only apply
 * to objects created by the usual owner. A project whose migrations were applied some other way gets
 * none of them, so the migrations must not depend on them. \`defaultGrants: false\` reproduces that.
 */
const DEFAULT_GRANTS = `
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export type Actor =
  | { role: "anon" }
  | { role: "authenticated"; uid: string }
  | { role: "service_role" };

export async function freshDb(
  opts: { defaultGrants?: boolean } = {},
): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(AUTH_STUB);
  if (opts.defaultGrants !== false) await db.exec(DEFAULT_GRANTS);
  const dir = path.resolve(import.meta.dirname, "../migrations");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const f of files) {
    try {
      await db.exec(readFileSync(path.join(dir, f), "utf8"));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    }
  }
  return db;
}

/** Run `fn` as an API role with the given JWT claims, always restoring the superuser afterwards. */
export async function as<T>(
  db: PGlite,
  actor: Actor,
  fn: () => Promise<T>,
): Promise<T> {
  const claims =
    actor.role === "authenticated"
      ? { sub: actor.uid, role: "authenticated" }
      : actor.role === "service_role"
        ? { role: "service_role" }
        : { role: "anon" };
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify(claims),
  ]);
  await db.exec(`set role ${actor.role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

export async function makeUser(db: PGlite, id: string): Promise<string> {
  await db.query("insert into auth.users (id, email) values ($1, $2)", [
    id,
    `${id}@example.test`,
  ]);
  return id;
}

export const U1 = "00000000-0000-4000-8000-000000000001";
export const U2 = "00000000-0000-4000-8000-000000000002";
export const ADMIN = "00000000-0000-4000-8000-0000000000aa";
