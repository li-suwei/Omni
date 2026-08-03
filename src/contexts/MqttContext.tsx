import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { storage, initStorage } from '@/lib/storage';

// ===== Storage Keys =====
const STORAGE_CONNECTIONS = 'mqtt_connections';
const STORAGE_FOLDERS = 'mqtt_folders';
const STORAGE_SAVED_MESSAGES = 'mqtt_saved_messages';
const STORAGE_SAVED_MESSAGE_FOLDERS = 'mqtt_saved_message_folders';
const STORAGE_SUBSCRIPTIONS = 'mqtt_subscriptions';

// ===== Types =====
export interface MqttConnectionConfig {
  id: string;
  name: string;
  protocol: 'mqtt' | 'mqtts' | 'ws' | 'wss';
  host: string;
  port: number;
  clientId: string;
  username?: string;
  password?: string;
  mqttVersion: '5.0' | '3.1.1' | '3.1';
  connectTimeout: number;
  keepalive: number;
  autoReconnect: boolean;
  reconnectPeriod: number;
  cleanStart: boolean;
  ssl: boolean;
  will?: {
    topic: string;
    qos: 0 | 1 | 2;
    retain: boolean;
    payload: string;
  };
  folderId?: string;
}

export interface MqttFolder {
  id: string;
  name: string;
  children: (MqttFolder | string)[]; // string = connection id
}

export interface Subscription {
  id: string;
  topic: string;
  name: string;
  qos: 0 | 1 | 2;
  enabled: boolean;
}

export interface ReceivedMessage {
  topic: string;
  payload: string;
  qos: number;
  retain: boolean;
  time: string;
  size: number;
}

export interface SentMessage {
  topic: string;
  payload: string;
  qos: number;
  retain: boolean;
  time: string;
  encoding?: string;
}

export interface LogEntry {
  time: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
}

export interface SavedMessage {
  id: string;
  name: string;
  topic: string;
  qos: 0 | 1 | 2;
  payload: string;
  folderId?: string;
}

export interface SavedMessageFolder {
  id: string;
  name: string;
  children: (SavedMessageFolder | string)[]; // string = saved message id
}

interface MqttContextType {
  // Connections
  connections: MqttConnectionConfig[];
  connectionFolders: MqttFolder[];
  folders: MqttFolder[];
  currentConnectionId: string | null;
  connectionStatus: Record<string, 'connected' | 'disconnected' | 'reconnecting'>;
  addConnection: (config: MqttConnectionConfig, folderId?: string) => void;
  updateConnection: (config: MqttConnectionConfig) => void;
  removeConnection: (id: string) => void;
  setCurrentConnection: (id: string | null) => void;
  setConnectionStatus: (id: string, status: 'connected' | 'disconnected' | 'reconnecting') => void;

  // Folders
  addFolder: (name: string, parentId?: string) => void;
  removeFolder: (id: string) => void;
  moveConnection: (connId: string, targetFolderId: string | null) => void;
  moveFolder: (folderId: string, targetFolderId: string | null) => void;

  // Subscriptions
  subscriptions: Record<string, Subscription[]>;
  addSubscription: (connId: string, sub: Subscription) => void;
  removeSubscription: (connId: string, subId: string) => void;
  updateSubscription: (connId: string, subId: string, updates: Partial<Subscription>) => void;

  // Messages
  receivedMessages: Record<string, ReceivedMessage[]>;
  sentMessages: Record<string, SentMessage[]>;
  addReceivedMessage: (connId: string, msg: ReceivedMessage) => void;
  addSentMessage: (connId: string, msg: SentMessage) => void;
  clearMessages: (connId: string) => void;
  clearReceivedMessages: (connId: string) => void;
  clearSentMessages: (connId: string) => void;

  // Logs
  logs: Record<string, LogEntry[]>;
  addLog: (connId: string, log: LogEntry) => void;
  clearLogs: (connId: string) => void;

  // Saved Messages
  savedMessages: SavedMessage[];
  savedMessageFolders: SavedMessageFolder[];
  addSavedMessage: (msg: SavedMessage) => void;
  updateSavedMessage: (msg: SavedMessage) => void;
  removeSavedMessage: (id: string) => void;
  addSavedMessageFolder: (name: string, parentId?: string) => void;
  removeSavedMessageFolder: (id: string) => void;
  moveSavedMessage: (msgId: string, targetFolderId: string | null) => void;
  moveSavedMessageFolder: (folderId: string, targetFolderId: string | null) => void;
}

const MqttContext = createContext<MqttContextType | null>(null);

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

function generateClientId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = 'tools_';
  for (let i = 0; i < 8; i++) result += chars.charAt(Math.floor(Math.random() * chars.length));
  return result;
}

export { generateId, generateClientId };

export function MqttProvider({ children }: { children: ReactNode }) {
  // 先以空值挂载，待 initStorage 完成后在 useEffect 中从缓存回填，
  // 避免「等缓存才能挂载」导致整棵 UI 树被阻塞、首屏白屏。
  const [connections, setConnections] = useState<MqttConnectionConfig[]>([]);
  const [connectionFolders, setConnectionFolders] = useState<MqttFolder[]>([]);
  const [currentConnectionId, setCurrentConnectionId] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatusState] = useState<Record<string, 'connected' | 'disconnected' | 'reconnecting'>>({});

  const [subscriptions, setSubscriptions] = useState<Record<string, Subscription[]>>({});
  const [receivedMessages, setReceivedMessages] = useState<Record<string, ReceivedMessage[]>>({});
  const [sentMessages, setSentMessages] = useState<Record<string, SentMessage[]>>({});
  const [logs, setLogs] = useState<Record<string, LogEntry[]>>({});

  const [savedMessages, setSavedMessages] = useState<SavedMessage[]>([]);
  const [savedMessageFolders, setSavedMessageFolders] = useState<SavedMessageFolder[]>([]);

  // 挂载后异步回填持久化数据（与首屏渲染并行，不阻塞 UI）
  useEffect(() => {
    let cancelled = false;
    initStorage().then(() => {
      if (cancelled) return;
      setConnections(storage.getJSONSync<MqttConnectionConfig[]>(STORAGE_CONNECTIONS) ?? []);
      setConnectionFolders(storage.getJSONSync<MqttFolder[]>(STORAGE_FOLDERS) ?? []);
      setSubscriptions(storage.getJSONSync<Record<string, Subscription[]>>(STORAGE_SUBSCRIPTIONS) ?? {});
      setSavedMessages(storage.getJSONSync<SavedMessage[]>(STORAGE_SAVED_MESSAGES) ?? []);
      setSavedMessageFolders(storage.getJSONSync<SavedMessageFolder[]>(STORAGE_SAVED_MESSAGE_FOLDERS) ?? []);
    });
    return () => { cancelled = true; };
  }, []);

  const addConnection = useCallback((config: MqttConnectionConfig, folderId?: string) => {
    const connWithFolder = folderId ? { ...config, folderId } : config;
    setConnections(prev => {
      const next = [...prev, connWithFolder];
      storage.setJSONSync(STORAGE_CONNECTIONS, next);
      return next;
    });
    if (folderId) {
      setConnectionFolders(prev => {
        const next = prev.map(f => f.id === folderId ? { ...f, children: [...f.children, config.id] } : f);
        storage.setJSONSync(STORAGE_FOLDERS, next);
        return next;
      });
    }
  }, []);

  const updateConnection = useCallback((config: MqttConnectionConfig) => {
    setConnections(prev => {
      const next = prev.map(c => c.id === config.id ? config : c);
      storage.setJSONSync(STORAGE_CONNECTIONS, next);
      return next;
    });
  }, []);

  const removeConnection = useCallback((id: string) => {
    setConnections(prev => {
      const next = prev.filter(c => c.id !== id);
      storage.setJSONSync(STORAGE_CONNECTIONS, next);
      return next;
    });
    setConnectionFolders(prev => {
      const next = prev.map(f => ({ ...f, children: f.children.filter(c => c !== id) }));
      storage.setJSONSync(STORAGE_FOLDERS, next);
      return next;
    });
    setConnectionStatusState(prev => { const n = { ...prev }; delete n[id]; return n; });
    setSubscriptions(prev => {
      const n = { ...prev }; delete n[id];
      storage.setJSONSync(STORAGE_SUBSCRIPTIONS, n);
      return n;
    });
    setReceivedMessages(prev => { const n = { ...prev }; delete n[id]; return n; });
    setSentMessages(prev => { const n = { ...prev }; delete n[id]; return n; });
    setLogs(prev => { const n = { ...prev }; delete n[id]; return n; });
    if (currentConnectionId === id) setCurrentConnectionId(null);
  }, [currentConnectionId]);

  const setCurrentConnection = useCallback((id: string | null) => {
    setCurrentConnectionId(id);
  }, []);

  const setConnectionStatus = useCallback((id: string, status: 'connected' | 'disconnected' | 'reconnecting') => {
    setConnectionStatusState(prev => ({ ...prev, [id]: status }));
  }, []);

  // 文件夹采用「扁平数组 + children 存子级 id（子文件夹 id 和连接 id）」的模型
  const addFolder = useCallback((name: string, parentId?: string) => {
    const folder: MqttFolder = { id: generateId(), name, children: [] };
    setConnectionFolders(prev => {
      const next = [...prev, folder];
      const result = !parentId ? next : next.map(f => f.id === parentId ? { ...f, children: [...f.children, folder.id] } : f);
      storage.setJSONSync(STORAGE_FOLDERS, result);
      return result;
    });
  }, []);

  const removeFolder = useCallback((id: string) => {
    setConnectionFolders(prev => {
      // 收集该文件夹及其所有子孙文件夹
      const toRemove = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of prev) {
          if (toRemove.has(f.id)) {
            for (const c of f.children) {
              if (typeof c === 'string' && prev.some(ff => ff.id === c) && !toRemove.has(c)) { toRemove.add(c); changed = true; }
            }
          }
        }
      }
      const result = prev
        .filter(f => !toRemove.has(f.id))
        .map(f => ({ ...f, children: f.children.filter(c => !(typeof c === 'string' && toRemove.has(c))) }));
      storage.setJSONSync(STORAGE_FOLDERS, result);
      return result;
    });
  }, []);

  const moveConnection = useCallback((connId: string, targetFolderId: string | null) => {
    setConnectionFolders(prev => {
      const result = prev.map(f => {
        const children = f.children.filter(c => c !== connId);
        if (f.id === targetFolderId && !children.includes(connId)) return { ...f, children: [...children, connId] };
        return { ...f, children };
      });
      storage.setJSONSync(STORAGE_FOLDERS, result);
      return result;
    });
    setConnections(prev => {
      const result = prev.map(c => c.id === connId ? { ...c, folderId: targetFolderId || undefined } : c);
      storage.setJSONSync(STORAGE_CONNECTIONS, result);
      return result;
    });
  }, []);

  const moveFolder = useCallback((folderId: string, targetFolderId: string | null) => {
    if (folderId === targetFolderId) return;
    setConnectionFolders(prev => {
      // 计算 folderId 的所有子孙，禁止把文件夹拖进自己的子孙里（成环）
      const desc = new Set<string>([folderId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of prev) {
          if (desc.has(f.id)) {
            for (const c of f.children) {
              if (typeof c === 'string' && prev.some(ff => ff.id === c) && !desc.has(c)) { desc.add(c); changed = true; }
            }
          }
        }
      }
      if (targetFolderId && desc.has(targetFolderId)) return prev;
      const result = prev.map(f => {
        const children = f.children.filter(c => c !== folderId);
        if (f.id === targetFolderId && !children.includes(folderId)) return { ...f, children: [...children, folderId] };
        return { ...f, children };
      });
      storage.setJSONSync(STORAGE_FOLDERS, result);
      return result;
    });
  }, []);

  const addSubscription = useCallback((connId: string, sub: Subscription) => {
    setSubscriptions(prev => {
      const next = { ...prev, [connId]: [...(prev[connId] || []), sub] };
      storage.setJSONSync(STORAGE_SUBSCRIPTIONS, next);
      return next;
    });
  }, []);

  const removeSubscription = useCallback((connId: string, subId: string) => {
    setSubscriptions(prev => {
      const next = { ...prev, [connId]: (prev[connId] || []).filter(s => s.id !== subId) };
      storage.setJSONSync(STORAGE_SUBSCRIPTIONS, next);
      return next;
    });
  }, []);

  const updateSubscription = useCallback((connId: string, subId: string, updates: Partial<Subscription>) => {
    setSubscriptions(prev => {
      const next = { ...prev, [connId]: (prev[connId] || []).map(s => s.id === subId ? { ...s, ...updates } : s) };
      storage.setJSONSync(STORAGE_SUBSCRIPTIONS, next);
      return next;
    });
  }, []);

  const addReceivedMessage = useCallback((connId: string, msg: ReceivedMessage) => {
    setReceivedMessages(prev => ({
      ...prev,
      [connId]: [...(prev[connId] || []), msg].slice(-200),
    }));
  }, []);

  const addSentMessage = useCallback((connId: string, msg: SentMessage) => {
    setSentMessages(prev => ({
      ...prev,
      [connId]: [...(prev[connId] || []), msg].slice(-200),
    }));
  }, []);

  const clearMessages = useCallback((connId: string) => {
    setReceivedMessages(prev => ({ ...prev, [connId]: [] }));
    setSentMessages(prev => ({ ...prev, [connId]: [] }));
  }, []);

  const clearReceivedMessages = useCallback((connId: string) => {
    setReceivedMessages(prev => ({ ...prev, [connId]: [] }));
  }, []);

  const clearSentMessages = useCallback((connId: string) => {
    setSentMessages(prev => ({ ...prev, [connId]: [] }));
  }, []);

  const addLog = useCallback((connId: string, log: LogEntry) => {
    setLogs(prev => ({
      ...prev,
      [connId]: [...(prev[connId] || []), log].slice(-500),
    }));
  }, []);

  const clearLogs = useCallback((connId: string) => {
    setLogs(prev => ({ ...prev, [connId]: [] }));
  }, []);

  const addSavedMessage = useCallback((msg: SavedMessage) => {
    setSavedMessages(prev => {
      const next = [...prev, msg];
      storage.setJSONSync(STORAGE_SAVED_MESSAGES, next);
      return next;
    });
    if (msg.folderId) {
      setSavedMessageFolders(prev => {
        const next = prev.map(f => f.id === msg.folderId ? { ...f, children: [...f.children, msg.id] } : f);
        storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, next);
        return next;
      });
    }
  }, []);

  const updateSavedMessage = useCallback((msg: SavedMessage) => {
    const oldMsg = savedMessages.find(m => m.id === msg.id);
    const oldFolderId = oldMsg?.folderId;
    const newFolderId = msg.folderId || undefined;
    setSavedMessages(prev => {
      const next = prev.map(m => m.id === msg.id ? msg : m);
      storage.setJSONSync(STORAGE_SAVED_MESSAGES, next);
      return next;
    });
    // 分组变化时，在文件夹 children 中同步移动消息 id
    if (oldFolderId !== newFolderId) {
      setSavedMessageFolders(prev => {
        const next = prev.map(f => {
          let children = f.children.filter(c => c !== msg.id);
          if (f.id === newFolderId && !children.includes(msg.id)) children = [...children, msg.id];
          return { ...f, children };
        });
        storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, next);
        return next;
      });
    }
  }, [savedMessages]);

  const removeSavedMessage = useCallback((id: string) => {
    setSavedMessages(prev => {
      const next = prev.filter(m => m.id !== id);
      storage.setJSONSync(STORAGE_SAVED_MESSAGES, next);
      return next;
    });
    setSavedMessageFolders(prev => {
      const next = prev.map(f => ({ ...f, children: f.children.filter(c => c !== id) }));
      storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, next);
      return next;
    });
  }, []);

  // 与连接文件夹一致：扁平数组 + children 存子级 id
  const addSavedMessageFolder = useCallback((name: string, parentId?: string) => {
    const folder: SavedMessageFolder = { id: generateId(), name, children: [] };
    setSavedMessageFolders(prev => {
      const next = [...prev, folder];
      const result = !parentId ? next : next.map(f => f.id === parentId ? { ...f, children: [...f.children, folder.id] } : f);
      storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, result);
      return result;
    });
  }, []);

  const removeSavedMessageFolder = useCallback((id: string) => {
    setSavedMessageFolders(prev => {
      const toRemove = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of prev) {
          if (toRemove.has(f.id)) {
            for (const c of f.children) {
              if (typeof c === 'string' && prev.some(ff => ff.id === c) && !toRemove.has(c)) { toRemove.add(c); changed = true; }
            }
          }
        }
      }
      const result = prev
        .filter(f => !toRemove.has(f.id))
        .map(f => ({ ...f, children: f.children.filter(c => !(typeof c === 'string' && toRemove.has(c))) }));
      storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, result);
      return result;
    });
  }, []);

  const moveSavedMessage = useCallback((msgId: string, targetFolderId: string | null) => {
    setSavedMessageFolders(prev => {
      const result = prev.map(f => {
        const children = f.children.filter(c => c !== msgId);
        if (f.id === targetFolderId && !children.includes(msgId)) return { ...f, children: [...children, msgId] };
        return { ...f, children };
      });
      storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, result);
      return result;
    });
    setSavedMessages(prev => {
      const result = prev.map(m => m.id === msgId ? { ...m, folderId: targetFolderId || undefined } : m);
      storage.setJSONSync(STORAGE_SAVED_MESSAGES, result);
      return result;
    });
  }, []);

  const moveSavedMessageFolder = useCallback((folderId: string, targetFolderId: string | null) => {
    if (folderId === targetFolderId) return;
    setSavedMessageFolders(prev => {
      const desc = new Set<string>([folderId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of prev) {
          if (desc.has(f.id)) {
            for (const c of f.children) {
              if (typeof c === 'string' && prev.some(ff => ff.id === c) && !desc.has(c)) { desc.add(c); changed = true; }
            }
          }
        }
      }
      if (targetFolderId && desc.has(targetFolderId)) return prev;
      const result = prev.map(f => {
        const children = f.children.filter(c => c !== folderId);
        if (f.id === targetFolderId && !children.includes(folderId)) return { ...f, children: [...children, folderId] };
        return { ...f, children };
      });
      storage.setJSONSync(STORAGE_SAVED_MESSAGE_FOLDERS, result);
      return result;
    });
  }, []);

  return (
    <MqttContext.Provider value={{
      connections, connectionFolders, folders: connectionFolders, currentConnectionId, connectionStatus,
      addConnection, updateConnection, removeConnection, setCurrentConnection, setConnectionStatus,
      addFolder, removeFolder, moveConnection, moveFolder,
      subscriptions, addSubscription, removeSubscription, updateSubscription,
      receivedMessages, sentMessages, addReceivedMessage, addSentMessage, clearMessages, clearReceivedMessages, clearSentMessages,
      logs, addLog, clearLogs,
      savedMessages, savedMessageFolders,
      addSavedMessage, updateSavedMessage, removeSavedMessage,
      addSavedMessageFolder, removeSavedMessageFolder, moveSavedMessage, moveSavedMessageFolder,
    }}>
      {children}
    </MqttContext.Provider>
  );
}

export function useMqtt() {
  const ctx = useContext(MqttContext);
  if (!ctx) throw new Error('useMqtt must be used within MqttProvider');
  return ctx;
}
