/* ==========================================================================
   Armazenamento da API.
   - Com DATABASE_URL (Render): PostgreSQL, numa tabela chave/valor (mec3_kv).
   - Sem DATABASE_URL: Netlify Blobs (hospedagem antiga e testes locais).
   As duas implementações têm a mesma interface, incluindo gravação condicional
   (onlyIfNew / onlyIfMatch), que impede respostas duplicadas e edições perdidas.
   ========================================================================== */
import { getStore } from '@netlify/blobs';

let pool = null;
let preparado = null;

function opcoesSSL(url) {
  if (process.env.PGSSL === 'off') return false;
  const host = new URL(url).hostname;
  // Conexões internas do Render (ex.: dpg-xxxx-a) e locais dispensam SSL; as externas exigem.
  const interno = !host.includes('.') || host === 'localhost' || host === '127.0.0.1' || url.includes('host=/');
  return interno ? false : { rejectUnauthorized: false };
}

async function conexao() {
  if (!pool) {
    const { default: pg } = await import('pg');
    const url = process.env.DATABASE_URL;
    pool = new pg.Pool({ connectionString: url, ssl: opcoesSSL(url), max: 5, idleTimeoutMillis: 30000 });
    pool.on('error', (e) => console.error('[mec3-db] conexão perdida:', e.message));
    preparado = pool.query(`
      create table if not exists mec3_kv (
        key        text primary key,
        value      bytea not null,
        metadata   jsonb not null default '{}'::jsonb,
        etag       text not null,
        updated_at timestamptz not null default now()
      )`).catch((e) => { preparado = null; pool = null; throw e; });
  }
  await preparado;
  return pool;
}

const paraBuffer = (v) => {
  if (typeof v === 'string') return Buffer.from(v, 'utf8');
  if (v instanceof ArrayBuffer) return Buffer.from(new Uint8Array(v));
  if (ArrayBuffer.isView(v)) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  throw new TypeError('Valor não suportado');
};

class PgStore {
  constructor(nome) {
    this.ns = `${nome}/`;
  }

  async getWithMetadata(key, { type } = {}) {
    const db = await conexao();
    const { rows } = await db.query('select value, metadata, etag from mec3_kv where key = $1', [this.ns + key]);
    if (!rows.length) return null;
    const buf = rows[0].value;
    let data;
    if (type === 'json') data = JSON.parse(buf.toString('utf8'));
    else if (type === 'arrayBuffer') data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    else data = buf.toString('utf8');
    return { data, etag: rows[0].etag, metadata: rows[0].metadata || {} };
  }

  async get(key, opts) {
    const r = await this.getWithMetadata(key, opts);
    return r ? r.data : null;
  }

  async set(key, value, { metadata = {}, onlyIfNew, onlyIfMatch } = {}) {
    const db = await conexao();
    const etag = crypto.randomUUID();
    const args = [this.ns + key, paraBuffer(value), JSON.stringify(metadata), etag];
    let r;
    if (onlyIfNew) {
      r = await db.query('insert into mec3_kv (key, value, metadata, etag) values ($1, $2, $3, $4) on conflict (key) do nothing', args);
    } else if (onlyIfMatch) {
      r = await db.query('update mec3_kv set value = $2, metadata = $3, etag = $4, updated_at = now() where key = $1 and etag = $5', [...args, onlyIfMatch]);
    } else {
      r = await db.query(`insert into mec3_kv (key, value, metadata, etag) values ($1, $2, $3, $4)
        on conflict (key) do update set value = excluded.value, metadata = excluded.metadata, etag = excluded.etag, updated_at = now()`, args);
    }
    const modified = r.rowCount === 1;
    return { modified, etag: modified ? etag : undefined };
  }

  setJSON(key, data, opts) {
    return this.set(key, JSON.stringify(data), opts);
  }

  async delete(key) {
    const db = await conexao();
    await db.query('delete from mec3_kv where key = $1', [this.ns + key]);
  }

  async list({ prefix = '' } = {}) {
    const db = await conexao();
    const padrao = `${(this.ns + prefix).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const { rows } = await db.query("select key, etag from mec3_kv where key like $1 escape '\\' order by key", [padrao]);
    return { blobs: rows.map((r) => ({ key: r.key.slice(this.ns.length), etag: r.etag })), directories: [] };
  }
}

export const backend = () => (process.env.DATABASE_URL ? 'postgres' : 'netlify-blobs');

export function store(nome) {
  if (process.env.DATABASE_URL) return new PgStore(nome);
  return getStore({ name: nome, consistency: 'strong' });
}

/** Fecha as conexões (testes e desligamento). */
export async function fecharBanco() {
  if (pool) await pool.end();
  pool = null;
  preparado = null;
}

/** Teste rápido de conexão (usado em /api/saude). */
export async function verificarBanco() {
  if (process.env.DATABASE_URL) {
    const db = await conexao();
    await db.query('select 1');
    return 'postgres';
  }
  await store('mec3-uniformes').get('ajustes');
  return 'netlify-blobs';
}
