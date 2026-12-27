import fs from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import type { DatabaseState } from './types';

export function postgresEnabled() {
  const mode = process.env.JW_STORAGE ?? 'file';
  if (mode !== 'postgres' && mode !== 'file') throw new Error('Invalid JW_STORAGE');
  return mode === 'postgres';
}

const pools = globalThis as typeof globalThis & { jwPool?: Pool };

function database() {
  if (!pools.jwPool) {
    const host = process.env.JW_PG_HOST;
    const password = fs.readFileSync(process.env.JW_PG_PASSWORD_FILE || '/run/secrets/jw_app', 'utf8').trim();
    if (!host || !password) throw new Error('Missing PostgreSQL configuration');
    pools.jwPool = new Pool({
      host, password, user: 'jw_app', database: 'jointwork',
      max: 5, connectionTimeoutMillis: 5000, idleTimeoutMillis: 15000,
    });
    pools.jwPool.on('error', error => console.error('Idle PostgreSQL connection lost', error.name));
  }
  return pools.jwPool;
}

async function load(connection: Pool | PoolClient, lock: boolean): Promise<DatabaseState> {
  const { rows } = await connection.query(
    'SELECT payload FROM jointwork_state WHERE id = 1' + (lock ? ' FOR UPDATE' : '')
  );
  if (!rows[0]?.payload) throw new Error('Missing Jointwork state. Run migration first.');
  return rows[0].payload;
}

export function readPostgres() {
  return load(database(), false);
}

export async function updatePostgres<T>(
  apply: (raw: DatabaseState) => Promise<{ state: DatabaseState; result: T }>
): Promise<T> {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const { state, result } = await apply(await load(client, true));
    await client.query(
      'UPDATE jointwork_state SET payload = $1, revision = revision + 1 WHERE id = 1',
      [JSON.stringify(state)]
    );
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
