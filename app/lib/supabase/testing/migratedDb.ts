/** An embedded PostgreSQL with the full migration chain applied, for tests that need real SQL. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

async function applySupabaseStubs(target: PGlite): Promise<void> {
  await target.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;

    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text,
      raw_user_meta_data jsonb DEFAULT '{}'::jsonb
    );
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.role', true), '');
    $$;

    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
    CREATE TABLE storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text,
      name text,
      owner uuid
    );
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql AS $$
      SELECT (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1];
    $$;

    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY);

    CREATE PUBLICATION supabase_realtime;
  `);
}

export async function createMigratedDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { btree_gist } });
  await applySupabaseStubs(db);

  // Mirror the CLI: apply timestamped migrations only, in version order.
  const migrationsDir = join(process.cwd(), 'supabase', 'migrations');
  const migrationFiles = readdirSync(migrationsDir)
    .filter((name) => /^\d{14}_.+\.sql$/.test(name))
    .sort();
  if (migrationFiles.length <= 30) {
    throw new Error(`Only ${migrationFiles.length} migrations found`);
  }

  for (const name of migrationFiles) {
    try {
      await db.exec(readFileSync(join(migrationsDir, name), 'utf8'));
    } catch (error) {
      throw new Error(`Migration ${name} failed: ${(error as Error).message}`);
    }
  }
  return db;
}
