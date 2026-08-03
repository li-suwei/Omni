import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { storage } from '@/lib/storage';

export interface RedisConnectionConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  password?: string;
  dbIndex?: number;
  sslEnabled?: boolean;
}

export interface SavedConnection extends RedisConnectionConfig {
  createdAt: number;
  lastUsedAt: number;
  folderId?: string;
}

interface ConnectionContextType {
  currentConnection: SavedConnection | null;
  savedConnections: SavedConnection[];
  isLoading: boolean;
  setCurrentConnection: (conn: SavedConnection | null) => void;
  saveConnection: (conn: SavedConnection) => Promise<void>;
  removeConnection: (id: string) => Promise<void>;
  updateLastUsed: (id: string) => Promise<void>;
  refreshConnections: () => Promise<void>;
}

const ConnectionContext = createContext<ConnectionContextType | null>(null);

// storage.findMany 走 `SELECT *`，返回的是 snake_case 列（db_index / ssl_enabled / …），
// 而 SavedConnection 用 camelCase。若不映射，conn.dbIndex 永远 undefined，
// 连接项的「host:port · dbN」与切换 db 后的显示都不会跟着更新。
function mapConnectionRow(row: Record<string, unknown>): SavedConnection {
  return {
    id: row.id as string,
    name: row.name as string,
    host: row.host as string,
    port: row.port as number,
    password: (row.password as string | null | undefined) ?? undefined,
    dbIndex: (row.db_index as number | undefined) ?? 0,
    sslEnabled: !!row.ssl_enabled,
    folderId: (row.folder_id as string | null | undefined) ?? undefined,
    createdAt: row.created_at as number,
    lastUsedAt: row.updated_at as number,
  };
}

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [savedConnections, setSavedConnections] = useState<SavedConnection[]>([]);
  const [currentConnection, setCurrentConnectionState] = useState<SavedConnection | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // 加载连接列表
  const refreshConnections = useCallback(async () => {
    try {
      const rows = await storage.findMany<Record<string, unknown>>('redis_connections');
      setSavedConnections(rows.map(mapConnectionRow));
    } catch (err) {
      console.error('Failed to load connections:', err);
    }
  }, []);

  // 初始化加载
  useEffect(() => {
    (async () => {
      setIsLoading(true);
      await refreshConnections();
      // 恢复上次连接
      const lastConn = await storage.getPreference<SavedConnection>('redis_current_connection');
      if (lastConn) {
        setCurrentConnectionState(lastConn);
      }
      setIsLoading(false);
    })();
  }, [refreshConnections]);

  const setCurrentConnection = useCallback(async (conn: SavedConnection | null) => {
    setCurrentConnectionState(conn);
    if (conn) {
      await storage.setPreference('redis_current_connection', conn);
    } else {
      await storage.setPreference('redis_current_connection', null);
    }
  }, []);

  const saveConnection = useCallback(async (conn: SavedConnection) => {
    const existing = savedConnections.find((c) => c.id === conn.id);
    if (existing) {
      await storage.update('redis_connections', conn.id, {
        name: conn.name,
        host: conn.host,
        port: conn.port,
        password: conn.password,
        db_index: conn.dbIndex ?? 0,
        ssl_enabled: conn.sslEnabled ? 1 : 0,
        folder_id: conn.folderId,
        updated_at: Date.now(),
      });
    } else {
      await storage.insert('redis_connections', {
        id: conn.id,
        name: conn.name,
        host: conn.host,
        port: conn.port,
        password: conn.password,
        db_index: conn.dbIndex ?? 0,
        ssl_enabled: conn.sslEnabled ? 1 : 0,
        folder_id: conn.folderId,
        created_at: conn.createdAt,
        updated_at: Date.now(),
      });
    }
    await refreshConnections();
  }, [savedConnections, refreshConnections]);

  const removeConnection = useCallback(async (id: string) => {
    await storage.delete('redis_connections', id);
    if (currentConnection?.id === id) {
      await setCurrentConnection(null);
    }
    await refreshConnections();
  }, [currentConnection, setCurrentConnection, refreshConnections]);

  const updateLastUsed = useCallback(async (id: string) => {
    await storage.update('redis_connections', id, { updated_at: Date.now() });
    await refreshConnections();
  }, [refreshConnections]);

  return (
    <ConnectionContext.Provider
      value={{
        currentConnection,
        savedConnections,
        isLoading,
        setCurrentConnection,
        saveConnection,
        removeConnection,
        updateLastUsed,
        refreshConnections,
      }}
    >
      {children}
    </ConnectionContext.Provider>
  );
}

export function useConnection() {
  const ctx = useContext(ConnectionContext);
  if (!ctx) throw new Error('useConnection must be used within ConnectionProvider');
  return ctx;
}
