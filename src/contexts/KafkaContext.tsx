import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { kafkaApi } from '@/lib/ipc';
import { storage } from '@/lib/storage';

// ============ Types ============
export interface KafkaConnectionConfig {
  id: string;
  name: string;
  connectionType: 'bootstrap' | 'zookeeper';
  bootstrapServers?: string;
  zookeeperAddress?: string;
  zookeeperPort?: number;
  zookeeperChroot?: string;
  authType: 'none' | 'sasl_plain' | 'sasl_scram_sha256' | 'sasl_scram_sha512' | 'gssapi' | 'oauthbearer';
  saslUsername?: string;
  saslPassword?: string;
  saslMechanism?: string;
  sslEnabled?: boolean;
  folderId?: string;
}

export interface KafkaTopicInfo {
  name: string;
  partitions: number;
  replicationFactor: number;
}

export interface KafkaPartitionInfo {
  id: number;
  leader: number;
  replicas: number[];
  isr: number[];
  startOffset: number;
  endOffset: number;
}

export interface KafkaTopicDetail {
  name: string;
  partitions: KafkaPartitionInfo[];
  configs: Record<string, string>;
}

export interface KafkaMessage {
  partition: number;
  offset: number;
  timestamp: number | null;
  key: string | null;
  value: string;
  headers: Record<string, string>;
  size: number;
  valueTruncated: boolean;
}

interface KafkaContextType {
  // 连接管理
  connections: KafkaConnectionConfig[];
  activeConnectionId: string | null;
  isConnected: boolean;
  clusterInfo: Record<string, unknown> | null;
  isLoading: boolean;
  topicsLoading: boolean;
  messagesLoading: boolean;

  // Topic 管理
  topics: KafkaTopicInfo[];
  selectedTopic: string | null;
  topicDetail: KafkaTopicDetail | null;

  // 消息
  messages: KafkaMessage[];
  
  // 方法
  loadConnections: () => Promise<void>;
  saveConnection: (config: KafkaConnectionConfig) => Promise<void>;
  deleteConnection: (id: string) => Promise<void>;
  connect: (id: string, config?: KafkaConnectionConfig) => Promise<boolean>;
  disconnect: () => Promise<void>;
  fetchTopics: () => Promise<void>;
  selectTopic: (topicName: string | null) => Promise<void>;
  fetchTopicDetail: (topicName: string) => Promise<void>;
  createTopic: (name: string, partitions: number, replicationFactor: number, configs?: Record<string, string>) => Promise<boolean>;
  deleteTopic: (topicName: string) => Promise<boolean>;
  fetchMessages: (
    topicName: string,
    assignments: Array<{ partition: number; startOffset: number }>,
    scanLimit: number,
    keyword: string,
    maxResults: number,
    order: 'latest' | 'earliest',
    startTimestamp?: number | null,
    endTimestamp?: number | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  produceMessage: (topicName: string, key: string | null, value: string, partition: number | null, headers?: Record<string, string>) => Promise<boolean>;
  clearMessages: () => void;
}

const KafkaContext = createContext<KafkaContextType | null>(null);

// storage.findMany 走 `SELECT *`，返回的是 snake_case 列（bootstrap_servers / connection_type / …），
// 而 KafkaConnectionConfig 用 camelCase。若不映射，conn.bootstrapServers 永远 undefined，
// 列表项会显示 "undefined"，且 connect() 取不到地址导致连接失败、弹窗不关闭。
function mapConnectionRow(row: Record<string, unknown>): KafkaConnectionConfig {
  return {
    id: row.id as string,
    name: row.name as string,
    connectionType: (row.connection_type as 'bootstrap' | 'zookeeper') ?? 'bootstrap',
    bootstrapServers: (row.bootstrap_servers as string | null | undefined) ?? undefined,
    zookeeperAddress: (row.zookeeper_address as string | null | undefined) ?? undefined,
    zookeeperPort: (row.zookeeper_port as number | undefined) ?? 2181,
    zookeeperChroot: (row.zookeeper_chroot as string | null | undefined) ?? undefined,
    authType: (row.auth_type as KafkaConnectionConfig['authType']) ?? 'none',
    saslUsername: (row.sasl_username as string | null | undefined) ?? undefined,
    saslPassword: (row.sasl_password as string | null | undefined) ?? undefined,
    saslMechanism: (row.sasl_mechanism as string | null | undefined) ?? undefined,
    sslEnabled: !!row.ssl_enabled,
    folderId: (row.folder_id as string | null | undefined) ?? undefined,
  };
}

export function KafkaProvider({ children }: { children: ReactNode }) {
  const [connections, setConnections] = useState<KafkaConnectionConfig[]>([]);
  const [activeConnectionId, setActiveConnectionId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [clusterInfo, setClusterInfo] = useState<Record<string, unknown> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  
  const [topics, setTopics] = useState<KafkaTopicInfo[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [topicDetail, setTopicDetail] = useState<KafkaTopicDetail | null>(null);
  
  const [messages, setMessages] = useState<KafkaMessage[]>([]);

  // 加载连接列表
  const loadConnections = useCallback(async () => {
    try {
      const rows = await storage.findMany<Record<string, unknown>>('kafka_connections');
      setConnections(rows.map(mapConnectionRow));
    } catch (err) {
      console.error('Failed to load Kafka connections:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConnections();
  }, [loadConnections]);

  // 保存连接
  const saveConnection = useCallback(async (config: KafkaConnectionConfig) => {
    const existing = connections.find((c) => c.id === config.id);
    const now = Date.now();
    
    if (existing) {
      await storage.update('kafka_connections', config.id, {
        name: config.name,
        connection_type: config.connectionType,
        bootstrap_servers: config.bootstrapServers,
        zookeeper_address: config.zookeeperAddress,
        zookeeper_port: config.zookeeperPort ?? 2181,
        zookeeper_chroot: config.zookeeperChroot,
        auth_type: config.authType,
        sasl_username: config.saslUsername,
        sasl_password: config.saslPassword,
        sasl_mechanism: config.saslMechanism,
        ssl_enabled: config.sslEnabled ? 1 : 0,
        folder_id: config.folderId,
        updated_at: now,
      });
    } else {
      await storage.insert('kafka_connections', {
        id: config.id,
        name: config.name,
        connection_type: config.connectionType,
        bootstrap_servers: config.bootstrapServers,
        zookeeper_address: config.zookeeperAddress,
        zookeeper_port: config.zookeeperPort ?? 2181,
        zookeeper_chroot: config.zookeeperChroot,
        auth_type: config.authType,
        sasl_username: config.saslUsername,
        sasl_password: config.saslPassword,
        sasl_mechanism: config.saslMechanism,
        ssl_enabled: config.sslEnabled ? 1 : 0,
        folder_id: config.folderId,
        created_at: now,
        updated_at: now,
      });
    }
    await loadConnections();
  }, [connections, loadConnections]);

  // 删除连接
  const deleteConnection = useCallback(async (id: string) => {
    if (activeConnectionId === id) {
      await disconnect();
    }
    await storage.delete('kafka_connections', id);
    await loadConnections();
  }, [activeConnectionId, loadConnections]);

  // 连接
  const connect = useCallback(async (id: string, overrideConfig?: KafkaConnectionConfig): Promise<boolean> => {
    // 优先用调用方传入的 config（保存后立即连接时，connections 闭包尚未更新，列表里找不到新连接）
    const config = overrideConfig ?? connections.find((c) => c.id === id);
    if (!config) return false;

    try {
      const res = await kafkaApi.connect({
        id: config.id,
        name: config.name,
        connectionType: config.connectionType,
        bootstrapServers: config.bootstrapServers,
        zookeeperAddress: config.zookeeperAddress,
        zookeeperPort: config.zookeeperPort,
        zookeeperChroot: config.zookeeperChroot,
        authType: config.authType,
        saslUsername: config.saslUsername,
        saslPassword: config.saslPassword,
        saslMechanism: config.saslMechanism,
        sslEnabled: config.sslEnabled,
      });

      if (res.success) {
        setActiveConnectionId(id);
        setIsConnected(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [connections]);

  // 断开连接：先清 UI 状态（立即响应），后端 drop 客户端可能慢（离组/flush）放后台不阻塞
  const disconnect = useCallback(async () => {
    const id = activeConnectionId;
    setActiveConnectionId(null);
    setIsConnected(false);
    setClusterInfo(null);
    setTopics([]);
    setTopicsLoading(false);
    setSelectedTopic(null);
    setTopicDetail(null);
    setMessages([]);
    setMessagesLoading(false);
    if (id) {
      kafkaApi.disconnect(id).catch(() => {});
    }
  }, [activeConnectionId]);

  // 获取 Topic 列表（仅 metadata，秒回）
  const fetchTopics = useCallback(async () => {
    if (!activeConnectionId) return;
    setTopicsLoading(true);
    try {
      const res = await kafkaApi.listTopics(activeConnectionId);
      if (res.success && res.data) {
        setTopics(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch topics:', err);
    } finally {
      setTopicsLoading(false);
    }
  }, [activeConnectionId]);

  // 选择 Topic
  const selectTopic = useCallback(async (topicName: string | null) => {
    setSelectedTopic(topicName);
    setMessages([]);
    if (topicName) {
      await fetchTopicDetail(topicName);
    } else {
      setTopicDetail(null);
    }
  }, []);

  // 获取 Topic 详情
  const fetchTopicDetail = useCallback(async (topicName: string) => {
    if (!activeConnectionId) return;
    try {
      const res = await kafkaApi.getTopicDetail(activeConnectionId, topicName);
      if (res.success && res.data) {
        setTopicDetail(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch topic detail:', err);
    }
  }, [activeConnectionId]);

  // 创建 Topic
  const createTopic = useCallback(async (name: string, partitions: number, replicationFactor: number, configs?: Record<string, string>): Promise<boolean> => {
    if (!activeConnectionId) return false;
    try {
      const res = await kafkaApi.createTopic(activeConnectionId, name, partitions, replicationFactor, configs);
      if (res.success) {
        await fetchTopics();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [activeConnectionId, fetchTopics]);

  // 删除 Topic
  const deleteTopic = useCallback(async (topicName: string): Promise<boolean> => {
    if (!activeConnectionId) return false;
    try {
      const res = await kafkaApi.deleteTopic(activeConnectionId, topicName);
      if (res.success) {
        if (selectedTopic === topicName) {
          setSelectedTopic(null);
          setTopicDetail(null);
        }
        await fetchTopics();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [activeConnectionId, selectedTopic, fetchTopics]);

  // 查询消息
  // 后端按 assignments + scanLimit 拉一批原始消息；这里再做关键词过滤与条数截断：
  //   - keyword: 子串匹配 value 或 key（后端不感知关键词，只负责快速拉原始窗口）
  //   - maxResults: 最终返回条数上限。order='latest' 取窗口内最新的 maxResults 条；
  //     order='earliest' 取最早的 maxResults 条。
  // scanLimit 是后端原始拉取上限（带关键词时由调用方放大成更大窗口以保证能筛出足够结果）。
  // 返回 { ok, error? }：失败时显式置空并把后端错误带回去 toast，不再静默吞掉。
  const fetchMessagesFn = useCallback(async (
    topicName: string,
    assignments: Array<{ partition: number; startOffset: number }>,
    scanLimit: number,
    keyword: string,
    maxResults: number,
    order: 'latest' | 'earliest',
    startTimestamp?: number | null,
    endTimestamp?: number | null,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!activeConnectionId) return { ok: false, error: '未连接' };
    setMessagesLoading(true);
    setMessages([]);
    // 后端就地关键词过滤 + 命中达 maxResults 提前停止 + value 截断为预览（512 字节，够列表显示）。
    // 流式接收：raw 攒住后端回传的（已过滤）命中，onDone 触发时批次必然到齐，
    // 此时再做多分区排序与 maxResults 截断（保证最新/最早语义稳定）。
    const PREVIEW_CAP = 512;
    const raw: KafkaMessage[] = [];
    let streamError: string | null = null;
    try {
      await kafkaApi.fetchMessagesStream(
        activeConnectionId, topicName, assignments, scanLimit, maxResults,
        keyword || null, PREVIEW_CAP,
        startTimestamp ?? null, endTimestamp ?? null,
        {
          onBatch: (items) => { raw.push(...items); },
          onDone: () => {
            let msgs: KafkaMessage[] = raw;
            // 多分区混合后按 (partition, offset) 排序，保证最新/最早截断语义稳定
            msgs = [...msgs].sort((a, b) => a.partition - b.partition || a.offset - b.offset);
            const cap = Math.max(0, maxResults);
            if (order === 'latest') {
              msgs = msgs.slice(Math.max(0, msgs.length - cap));
            } else {
              msgs = msgs.slice(0, cap);
            }
            setMessages(msgs);
          },
          onError: (message) => { streamError = message; setMessages([]); },
        },
      );
      if (streamError) return { ok: false, error: streamError };
      return { ok: true };
    } catch (err) {
      console.error('Failed to fetch messages:', err);
      setMessages([]);
      return { ok: false, error: err instanceof Error ? err.message : '查询失败' };
    } finally {
      setMessagesLoading(false);
    }
  }, [activeConnectionId]);

  // 发送消息
  const produceMessage = useCallback(async (topicName: string, key: string | null, value: string, partition: number | null, headers?: Record<string, string>): Promise<boolean> => {
    if (!activeConnectionId) return false;
    try {
      const res = await kafkaApi.produceMessage(activeConnectionId, topicName, key, value, partition, headers);
      return res.success;
    } catch {
      return false;
    }
  }, [activeConnectionId]);

  // 清空消息
  const clearMessages = useCallback(() => {
    setMessages([]);
    setMessagesLoading(false);
  }, []);

  return (
    <KafkaContext.Provider
      value={{
        connections,
        activeConnectionId,
        isConnected,
        clusterInfo,
        isLoading,
        topicsLoading,
        messagesLoading,
        topics,
        selectedTopic,
        topicDetail,
        messages,
        loadConnections,
        saveConnection,
        deleteConnection,
        connect,
        disconnect,
        fetchTopics,
        selectTopic,
        fetchTopicDetail,
        createTopic,
        deleteTopic,
        fetchMessages: fetchMessagesFn,
        produceMessage,
        clearMessages,
      }}
    >
      {children}
    </KafkaContext.Provider>
  );
}

export function useKafka() {
  const ctx = useContext(KafkaContext);
  if (!ctx) throw new Error('useKafka must be used within KafkaProvider');
  return ctx;
}
