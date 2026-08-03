/**
 * Tauri SQLite 存储层
 * 替代 localStorage，提供持久化数据存储
 * 支持同步 API（基于内存缓存）和异步 API（基于 SQLite）
 */
import Database from '@tauri-apps/plugin-sql';

let db: Database | null = null;
let initPromise: Promise<void> | null = null;

// 内存缓存（用于同步读取）
const memoryCache: Record<string, string> = {};
let cacheLoaded = false;

// 获取数据库实例（单例）
async function getDb(): Promise<Database> {
  if (!db) {
    db = await Database.load('sqlite:nexus.db');
    await initTables(db);
  }
  return db;
}

// 初始化数据表
async function initTables(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS kv_store (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Redis 连接
    CREATE TABLE IF NOT EXISTS redis_connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      host TEXT NOT NULL DEFAULT 'localhost',
      port INTEGER NOT NULL DEFAULT 6379,
      password TEXT,
      db_index INTEGER NOT NULL DEFAULT 0,
      ssl_enabled INTEGER NOT NULL DEFAULT 0,
      folder_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- MQTT 连接
    CREATE TABLE IF NOT EXISTS mqtt_connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      broker_url TEXT NOT NULL,
      protocol TEXT NOT NULL DEFAULT 'mqtt',
      client_id TEXT,
      username TEXT,
      password TEXT,
      keep_alive INTEGER NOT NULL DEFAULT 60,
      clean_session INTEGER NOT NULL DEFAULT 1,
      mqtt_version TEXT NOT NULL DEFAULT '5.0',
      ssl_enabled INTEGER NOT NULL DEFAULT 0,
      will_topic TEXT,
      will_payload TEXT,
      will_qos INTEGER NOT NULL DEFAULT 0,
      will_retain INTEGER NOT NULL DEFAULT 0,
      folder_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Kafka 连接
    CREATE TABLE IF NOT EXISTS kafka_connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      connection_type TEXT NOT NULL DEFAULT 'bootstrap',
      bootstrap_servers TEXT,
      zookeeper_address TEXT,
      zookeeper_port INTEGER NOT NULL DEFAULT 2181,
      zookeeper_chroot TEXT,
      auth_type TEXT NOT NULL DEFAULT 'none',
      sasl_username TEXT,
      sasl_password TEXT,
      sasl_mechanism TEXT,
      ssl_enabled INTEGER NOT NULL DEFAULT 0,
      folder_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 连接分组
    CREATE TABLE IF NOT EXISTS connection_folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      tool_type TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    -- MQTT 已保存消息
    CREATE TABLE IF NOT EXISTS saved_messages (
      id TEXT PRIMARY KEY,
      topic TEXT NOT NULL,
      payload TEXT NOT NULL,
      qos INTEGER NOT NULL DEFAULT 0,
      retain INTEGER NOT NULL DEFAULT 0,
      ref_message_id TEXT,
      folder_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 已保存消息分组
    CREATE TABLE IF NOT EXISTS saved_message_folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    -- 命令历史
    CREATE TABLE IF NOT EXISTS command_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tool_type TEXT NOT NULL,
      connection_id TEXT,
      command TEXT NOT NULL,
      result_status TEXT,
      executed_at INTEGER NOT NULL
    );
  `);
}

// 加载缓存（应用启动时调用一次）
export async function initStorage(): Promise<void> {
  if (cacheLoaded) return;
  if (initPromise) return initPromise;
  
  initPromise = (async () => {
    const database = await getDb();
    const rows = await database.select<Array<{ key: string; value: string }>>(
      'SELECT key, value FROM kv_store'
    );
    for (const row of rows) {
      memoryCache[row.key] = row.value;
    }
    cacheLoaded = true;
  })();
  
  return initPromise;
}

// 通用 CRUD 操作
export const storage = {
  // ============ 同步 API（基于内存缓存，兼容旧代码） ============
  
  getSync(key: string): string | null {
    return memoryCache[key] ?? null;
  },

  setSync(key: string, value: string): void {
    memoryCache[key] = value;
    // 异步写入 SQLite（不阻塞）
    getDb().then(database => {
      database.execute(
        'INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3',
        [key, value, Date.now()]
      );
    }).catch(console.error);
  },

  getJSONSync<T>(key: string): T | null {
    const val = memoryCache[key];
    if (val == null) return null;
    try {
      return JSON.parse(val) as T;
    } catch {
      return null;
    }
  },

  setJSONSync<T>(key: string, value: T): void {
    this.setSync(key, JSON.stringify(value));
  },

  // ============ 异步 JSON API ============

  async getJSON<T>(key: string): Promise<T | null> {
    const database = await getDb();
    const results = await database.select<Array<{ value: string }>>(
      'SELECT value FROM kv_store WHERE key = $1',
      [key]
    );
    if (results.length === 0) return null;
    try {
      return JSON.parse(results[0].value) as T;
    } catch {
      return null;
    }
  },

  async setJSON(key: string, value: unknown): Promise<void> {
    const strValue = JSON.stringify(value);
    memoryCache[key] = strValue;
    const database = await getDb();
    await database.execute(
      'INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3',
      [key, strValue, Date.now()]
    );
  },

  async remove(key: string): Promise<void> {
    delete memoryCache[key];
    const database = await getDb();
    await database.execute('DELETE FROM kv_store WHERE key = $1', [key]);
  },

  // ============ 异步 API（直接操作 SQLite） ============

  async findMany<T>(table: string, where?: Record<string, unknown>): Promise<T[]> {
    const database = await getDb();
    let sql = `SELECT * FROM ${table}`;
    const params: unknown[] = [];
    
    if (where && Object.keys(where).length > 0) {
      const conditions = Object.keys(where).map((key, i) => {
        params.push(where[key]);
        return `${key} = $${i + 1}`;
      });
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }
    
    sql += ' ORDER BY created_at DESC';
    return database.select<T[]>(sql, params);
  },

  async insert(table: string, data: Record<string, unknown>): Promise<void> {
    const database = await getDb();
    const keys = Object.keys(data);
    const values = Object.values(data);
    const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
    
    await database.execute(
      `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`,
      values
    );
  },

  async update(table: string, id: string, data: Record<string, unknown>): Promise<void> {
    const database = await getDb();
    const keys = Object.keys(data);
    const values = Object.values(data);
    const setClause = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
    
    await database.execute(
      `UPDATE ${table} SET ${setClause} WHERE id = $${keys.length + 1}`,
      [...values, id]
    );
  },

  async delete(table: string, id: string): Promise<void> {
    const database = await getDb();
    await database.execute(`DELETE FROM ${table} WHERE id = $1`, [id]);
  },

  async getPreference<T>(key: string): Promise<T | null> {
    const val = memoryCache[`pref_${key}`];
    if (val != null) {
      try { return JSON.parse(val) as T; } catch { return val as unknown as T; }
    }
    const database = await getDb();
    const results = await database.select<Array<{ value: string }>>(
      `SELECT value FROM kv_store WHERE key = $1`,
      [`pref_${key}`]
    );
    if (results.length === 0) return null;
    try {
      return JSON.parse(results[0].value) as T;
    } catch {
      return results[0].value as unknown as T;
    }
  },

  async setPreference(key: string, value: unknown): Promise<void> {
    const strValue = typeof value === 'string' ? value : JSON.stringify(value);
    const cacheKey = `pref_${key}`;
    memoryCache[cacheKey] = strValue;
    const database = await getDb();
    await database.execute(
      `INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET value = $2, updated_at = $3`,
      [cacheKey, strValue, Date.now()]
    );
  },

  // ============ 全量备份 / 恢复 ============

  async exportAll(): Promise<AppBackup> {
    const database = await getDb();
    const kvRows = await database.select<Array<{ key: string; value: string }>>(
      'SELECT key, value FROM kv_store'
    );
    const kv: Record<string, string> = {};
    for (const r of kvRows) kv[r.key] = r.value;

    const tablesData: Record<string, Record<string, unknown>[]> = {};
    for (const t of BACKUP_TABLES) {
      tablesData[t] = await database.select<Record<string, unknown>[]>(`SELECT * FROM ${t}`);
    }
    return { app: 'omni-devtools', schemaVersion: 1, exportedAt: Date.now(), kv, tables: tablesData };
  },

  async importAll(backup: AppBackup): Promise<void> {
    const database = await getDb();
    // kv_store：清空后按备份重写
    await database.execute('DELETE FROM kv_store');
    for (const [key, value] of Object.entries(backup.kv)) {
      await database.execute(
        'INSERT INTO kv_store (key, value, updated_at) VALUES ($1, $2, $3)',
        [key, value, Date.now()]
      );
    }
    // 行式表：逐表清空后重插
    for (const t of BACKUP_TABLES) {
      await database.execute(`DELETE FROM ${t}`);
      const rows = backup.tables[t] ?? [];
      for (const row of rows) {
        const keys = Object.keys(row);
        if (keys.length === 0) continue;
        const values = Object.values(row);
        const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
        await database.execute(
          `INSERT INTO ${t} (${keys.join(', ')}) VALUES (${placeholders})`,
          values
        );
      }
    }
    // 刷新内存缓存
    for (const k of Object.keys(memoryCache)) delete memoryCache[k];
    for (const [k, v] of Object.entries(backup.kv)) memoryCache[k] = v;
  }
};

// 参与全量备份的行式表
const BACKUP_TABLES = ['redis_connections', 'kafka_connections', 'connection_folders'] as const;

export interface AppBackup {
  app: string;
  schemaVersion: number;
  exportedAt: number;
  kv: Record<string, string>;
  tables: Record<string, Record<string, unknown>[]>;
}
