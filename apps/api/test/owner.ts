import { Client } from 'pg';

/**
 * Runs one statement as the database OWNER. The application connects as a restricted role that cannot
 * alter tables, so the specs that must switch an append-only trigger off to tidy up (the only way to delete
 * from those tables) do it through here, never through the app's own connection.
 */
export async function ownerExec(sql: string): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Rows from one query run as the database OWNER (fixtures and assertions the restricted role could not see). */
export async function ownerQuery<T extends Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return (await client.query<T>(sql, values)).rows;
  } finally {
    await client.end();
  }
}

/**
 * Runs statements as the database OWNER with triggers (and the foreign-key checks, which are triggers too) switched off
 * for this one transaction only. Tidying an append-only table used to `DISABLE TRIGGER` on the table itself, which is
 * seen by every other connection: two specs tidying the same table at the same time switched each other's guards off
 * mid-test. `session_replication_role` is local to this transaction, so nothing else is affected.
 */
export async function ownerExecUnguarded(sql: string): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(sql);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    await client.end();
  }
}
