import { Pool } from 'pg';

export function createPool(connectionString: string, max = 10): Pool {
  return new Pool({ connectionString, max, connectionTimeoutMillis: 5_000, statement_timeout: 10_000 });
}
