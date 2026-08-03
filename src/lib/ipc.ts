/**
 * Tauri IPC 通信层
 * 替代 HTTP fetch，通过 Tauri invoke 调用 Rust 后端
 */
import { invoke, Channel } from '@tauri-apps/api/core';

// 通用响应类型
interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
}

// ============ Redis IPC ============
export const redisApi = {
  // 测试连接
  async testConnection(config: {
    id: string;
    host: string;
    port: number;
    password?: string;
    sslEnabled?: boolean;
  }): Promise<ApiResponse> {
    // 后端 redis_test_connection 接收完整 RedisConfig（name/db 必填、字段为 ssl），
    // 这里补齐默认值做映射，避免 serde 反序列化缺字段报错。
    const fullConfig = {
      id: config.id,
      name: config.id,
      host: config.host,
      port: config.port,
      username: null,
      password: config.password ?? null,
      db: 0,
      ssl: !!config.sslEnabled,
    };
    return invoke('redis_test_connection', { config: fullConfig });
  },

  // 建立连接（写入连接池，返回连接 id）
  async connect(config: {
    id: string;
    name: string;
    host: string;
    port: number;
    password?: string;
    db?: number;
    ssl?: boolean;
  }): Promise<ApiResponse<string>> {
    const { id, name, host, port, password, db, ssl } = config;
    return invoke('redis_connect', {
      config: { id, name, host, port, username: null, password: password ?? null, db: db ?? 0, ssl: !!ssl },
    });
  },

  // 断开连接
  async disconnect(connectionId: string): Promise<ApiResponse> {
    return invoke('redis_disconnect', { connectionId });
  },

  // 获取服务器 INFO（只读，复用已建立的连接）
  async getServerInfo(connectionId: string): Promise<ApiResponse<string>> {
    return invoke('redis_get_server_info', { connectionId });
  },

  // 获取 Key 列表
  async scanKeys(connectionId: string, pattern: string, cursor: number, count: number): Promise<ApiResponse<{
    keys: Array<{ key: string; type: string; ttl: number }>;
    cursor: number;
  }>> {
    return invoke('redis_scan_keys', { connectionId, pattern, count, cursor });
  },

  // 获取 Key 值
  async getValue(connectionId: string, key: string): Promise<ApiResponse<{
    type: string;
    value: unknown;
    ttl: number;
  }>> {
    return invoke('redis_get_value', { connectionId, key });
  },

  // 设置 Key 值
  async setValue(connectionId: string, key: string, value: string, ttl?: number): Promise<ApiResponse> {
    return invoke('redis_set_value', { connectionId, key, value, ttl });
  },

  // 删除 Key
  async deleteKeys(connectionId: string, keys: string[]): Promise<ApiResponse> {
    return invoke('redis_delete_keys', { connectionId, keys });
  },

  // 执行命令
  async executeCommand(connectionId: string, command: string): Promise<ApiResponse<{
    result: string;
    type: string;
  }>> {
    return invoke('redis_execute_command', { connectionId, command });
  },

  // Hash 操作
  async hashGet(connectionId: string, key: string): Promise<ApiResponse<Record<string, string>>> {
    return invoke('redis_hash_get', { connectionId, key });
  },

  async hashSet(connectionId: string, key: string, field: string, value: string): Promise<ApiResponse> {
    return invoke('redis_hash_set', { connectionId, key, field, value });
  },

  async hashDelete(connectionId: string, key: string, fields: string[]): Promise<ApiResponse> {
    return invoke('redis_hash_delete', { connectionId, key, fields });
  },

  // List 操作
  async listGet(connectionId: string, key: string, start: number, stop: number): Promise<ApiResponse<string[]>> {
    return invoke('redis_list_get', { connectionId, key, start, stop });
  },

  async listPush(connectionId: string, key: string, values: string[], direction: 'left' | 'right'): Promise<ApiResponse> {
    return invoke('redis_list_push', { connectionId, key, values, direction });
  },

  async listPop(connectionId: string, key: string, direction: 'left' | 'right'): Promise<ApiResponse<string>> {
    return invoke('redis_list_pop', { connectionId, key, direction });
  },

  // Set 操作
  async setGet(connectionId: string, key: string): Promise<ApiResponse<string[]>> {
    return invoke('redis_set_get', { connectionId, key });
  },

  async setAdd(connectionId: string, key: string, members: string[]): Promise<ApiResponse> {
    return invoke('redis_set_add', { connectionId, key, members });
  },

  async setRemove(connectionId: string, key: string, members: string[]): Promise<ApiResponse> {
    return invoke('redis_set_remove', { connectionId, key, members });
  },

  // ZSet 操作
  async zsetGet(connectionId: string, key: string, start: number, stop: number): Promise<ApiResponse<Array<{ member: string; score: number }>>> {
    return invoke('redis_zset_get', { connectionId, key, start, stop });
  },

  async zsetAdd(connectionId: string, key: string, members: Array<{ member: string; score: number }>): Promise<ApiResponse> {
    // 后端 redis_zset_add 一次只接受单个 member+score，这里逐条调用。
    for (const m of members) {
      await invoke('redis_zset_add', { connectionId, key, member: m.member, score: m.score });
    }
    return { success: true };
  },

  async zsetRemove(connectionId: string, key: string, members: string[]): Promise<ApiResponse> {
    return invoke('redis_zset_remove', { connectionId, key, members });
  },

  // ============ 兼容旧 API 的别名 ============
  async getKeys(connectionId: string, pattern: string, _cursor: string, count: number): Promise<ApiResponse<{
    keys: Array<{ key: string; type: string; ttl: number }>;
    cursor: string;
  }>> {
    const result = await redisApi.scanKeys(connectionId, pattern, Number(_cursor) || 0, count);
    return { ...result, data: result.data ? { ...result.data, cursor: String(result.data.cursor) } : undefined };
  },

  async getString(connectionId: string, key: string): Promise<ApiResponse<{ value: string }>> {
    return invoke('redis_get_value', { connectionId, key });
  },

  async setString(connectionId: string, key: string, value: string, ttl?: number): Promise<ApiResponse> {
    return invoke('redis_set_value', { connectionId, key, value, ttl });
  },

  async getHash(connectionId: string, key: string): Promise<ApiResponse<Record<string, string>>> {
    return invoke('redis_hash_get', { connectionId, key });
  },

  async setHash(connectionId: string, key: string, fields: Array<{ field: string; value: string }>): Promise<ApiResponse> {
    // 批量设置需要逐个调用
    for (const f of fields) {
      await invoke('redis_hash_set', { connectionId, key, field: f.field, value: f.value });
    }
    return { success: true };
  },

  async deleteHashField(connectionId: string, key: string, field: string): Promise<ApiResponse> {
    return invoke('redis_hash_delete', { connectionId, key, fields: [field] });
  },

  async getList(connectionId: string, key: string, start: number, stop: number): Promise<ApiResponse<string[]>> {
    return invoke('redis_list_get', { connectionId, key, start, stop });
  },

  async pushList(connectionId: string, key: string, value: string, direction: 'left' | 'right'): Promise<ApiResponse> {
    return invoke('redis_list_push', { connectionId, key, values: [value], direction });
  },

  async setListItem(connectionId: string, key: string, index: number, value: string): Promise<ApiResponse> {
    return invoke('redis_execute_command', { connectionId, command: `LSET ${key} ${index} ${value}` });
  },

  async removeListValue(connectionId: string, key: string, value: string): Promise<ApiResponse> {
    return invoke('redis_execute_command', { connectionId, command: `LREM ${key} 1 ${value}` });
  },

  async getSet(connectionId: string, key: string, _cursor: string, _count: number): Promise<ApiResponse<{ members: string[]; cursor: string }>> {
    const result = await invoke('redis_set_get', { connectionId, key });
    return { success: true, data: { members: (result as any).data || [], cursor: '0' } };
  },

  async addSet(connectionId: string, key: string, member: string): Promise<ApiResponse> {
    return invoke('redis_set_add', { connectionId, key, members: [member] });
  },

  async removeSet(connectionId: string, key: string, member: string): Promise<ApiResponse> {
    return invoke('redis_set_remove', { connectionId, key, members: [member] });
  },

  async getZSet(connectionId: string, key: string, start: number, stop: number): Promise<ApiResponse<Array<{ member: string; score: number }>>> {
    return invoke('redis_zset_get', { connectionId, key, start, stop });
  },

  async addZSet(connectionId: string, key: string, member: string, score: number): Promise<ApiResponse> {
    return invoke('redis_zset_add', { connectionId, key, member, score });
  },

  async removeZSet(connectionId: string, key: string, member: string): Promise<ApiResponse> {
    return invoke('redis_zset_remove', { connectionId, key, members: [member] });
  },
};

// ============ MQTT IPC ============
//
// 后端 MqttConfig（src-tauri/src/services/mqtt.rs）字段为 snake_case 且
// name/host/port 为必填，这里做一次映射，避免 serde 反序列化缺字段报错。
function toBackendMqttConfig(config: {
  id: string;
  name?: string;
  host: string;
  port: number;
  protocol: string;
  clientId?: string;
  username?: string;
  password?: string;
  keepAlive?: number;
  cleanSession?: boolean;
  ssl?: boolean;
  will?: { topic: string; payload: string; qos: number; retain: boolean };
}) {
  return {
    id: config.id,
    name: config.name || config.id,
    host: config.host,
    port: config.port,
    protocol: config.protocol,
    client_id: config.clientId || `tools_${config.id}`,
    username: config.username ?? null,
    password: config.password ?? null,
    clean_session: config.cleanSession ?? true,
    keep_alive: config.keepAlive ?? 60,
    ssl: !!config.ssl,
    will: config.will && config.will.topic ? {
      topic: config.will.topic,
      payload: config.will.payload ?? '',
      qos: config.will.qos ?? 0,
      retain: !!config.will.retain,
    } : null,
  };
}

export const mqttApi = {
  // 连接
  async connect(config: {
    id: string;
    name?: string;
    host: string;
    port: number;
    protocol: string;
    clientId?: string;
    username?: string;
    password?: string;
    keepAlive?: number;
    cleanSession?: boolean;
    ssl?: boolean;
    will?: { topic: string; payload: string; qos: number; retain: boolean };
  }): Promise<ApiResponse> {
    return invoke('mqtt_connect', { config: toBackendMqttConfig(config) });
  },

  // 断开连接
  async disconnect(connectionId: string): Promise<ApiResponse> {
    return invoke('mqtt_disconnect', { connectionId });
  },

  // 测试连接
  async testConnection(config: {
    host: string;
    port: number;
    protocol: string;
    clientId?: string;
    username?: string;
    password?: string;
    ssl?: boolean;
  }): Promise<ApiResponse> {
    return invoke('mqtt_test_connection', {
      config: toBackendMqttConfig({ id: 'test', ...config }),
    });
  },

  // 订阅
  async subscribe(connectionId: string, topic: string, qos: number): Promise<ApiResponse> {
    return invoke('mqtt_subscribe', { connectionId, topic, qos });
  },

  // 取消订阅
  async unsubscribe(connectionId: string, topic: string): Promise<ApiResponse> {
    return invoke('mqtt_unsubscribe', { connectionId, topic });
  },

  // 发布消息
  async publish(connectionId: string, topic: string, payload: string, qos: number, retain: boolean): Promise<ApiResponse> {
    return invoke('mqtt_publish', { connectionId, topic, payload, qos, retain });
  },

  // 清除保留消息：后端未单独注册 mqtt_clear_retained 命令，
  // 按 MQTT 协议「发布空 payload + retain=true」即可清除该 topic 的保留消息。
  async clearRetained(connectionId: string, topic: string): Promise<ApiResponse> {
    return invoke('mqtt_publish', { connectionId, topic, payload: '', qos: 0, retain: true });
  },
};

// ============ Kafka IPC ============
export const kafkaApi = {
  // 连接
  // 后端 KafkaConfig 字段为 brokers / auth_type / username / password / ssl（且 name 必填），
  // 这里做驼峰→蛇形映射，否则 serde 反序列化缺字段报错、连接静默失败。
  async connect(config: {
    id: string;
    name?: string;
    connectionType: 'bootstrap' | 'zookeeper';
    bootstrapServers?: string;
    zookeeperAddress?: string;
    zookeeperPort?: number;
    zookeeperChroot?: string;
    authType: string;
    saslUsername?: string;
    saslPassword?: string;
    saslMechanism?: string;
    sslEnabled?: boolean;
  }): Promise<ApiResponse<string>> {
    return invoke('kafka_connect', {
      config: {
        id: config.id,
        name: config.name || config.id,
        brokers: config.bootstrapServers || '',
        auth_type: config.authType,
        username: config.saslUsername ?? null,
        password: config.saslPassword ?? null,
        ssl: !!config.sslEnabled,
      },
    });
  },

  // 断开连接
  async disconnect(connectionId: string): Promise<ApiResponse> {
    return invoke('kafka_disconnect', { connectionId });
  },

  // 测试连接
  async testConnection(config: {
    connectionType: 'bootstrap' | 'zookeeper';
    bootstrapServers?: string;
    zookeeperAddress?: string;
    zookeeperPort?: number;
    authType: string;
    saslUsername?: string;
    saslPassword?: string;
    sslEnabled?: boolean;
  }): Promise<ApiResponse> {
    return invoke('kafka_test_connection', { config });
  },

  // 获取 Topic 列表
  async listTopics(connectionId: string): Promise<ApiResponse<Array<{
    name: string;
    partitions: number;
    replicationFactor: number;
  }>>> {
    return invoke('kafka_list_topics', { connectionId });
  },

  // 获取 Topic 详情
  async getTopicDetail(connectionId: string, topicName: string): Promise<ApiResponse<{
    name: string;
    partitions: Array<{
      id: number;
      leader: number;
      replicas: number[];
      isr: number[];
      startOffset: number;
      endOffset: number;
    }>;
    configs: Record<string, string>;
  }>> {
    return invoke('kafka_get_topic_detail', { connectionId, topicName });
  },

  // 创建 Topic
  async createTopic(connectionId: string, topicName: string, partitions: number, replicationFactor: number, configs?: Record<string, string>): Promise<ApiResponse> {
    return invoke('kafka_create_topic', { connectionId, topicName, partitions, replicationFactor, configs });
  },

  // 删除 Topic
  async deleteTopic(connectionId: string, topicName: string): Promise<ApiResponse> {
    return invoke('kafka_delete_topic', { connectionId, topicName });
  },

  // 查询消息
  // assignments: 每个分区的查询指派 { partition, startOffset }。
  //   startOffset 哨兵：-1 = 最早(Beginning, retention 安全)，-2 = 最新末尾(End)，>=0 = 显式 offset。
  //   选"全部分区"时传多元素；选具体分区时传单元素。传空数组让后端查全部分区(最早)。
  async fetchMessages(
    connectionId: string,
    topicName: string,
    assignments: Array<{ partition: number; startOffset: number }>,
    maxMessages: number,
  ): Promise<ApiResponse<Array<{
    partition: number;
    offset: number;
    timestamp: number;
    key: string | null;
    value: string;
    headers: Record<string, string>;
    size: number;
  }>>> {
    return invoke('kafka_fetch_messages', { connectionId, topicName, assignments, maxMessages });
  },

  // 流式查询消息：Channel 分批推送 Batch，Done 在所有 Batch 之后投递（onDone 触发时批次到齐），
  // Error 表示出错。完成信号用 Done 事件，不用 invoke 返回（invoke 返回可能先于批次投递）。
  // maxMessages=扫描硬上限，maxResults=收集目标条数，keyword=后端就地过滤，previewCap=value 预览截断字节。
  async fetchMessagesStream(
    connectionId: string,
    topicName: string,
    assignments: Array<{ partition: number; startOffset: number }>,
    maxMessages: number,
    maxResults: number,
    keyword: string | null,
    previewCap: number,
    startTimestamp: number | null,
    endTimestamp: number | null,
    handlers: {
      onBatch: (items: Array<{
        partition: number;
        offset: number;
        timestamp: number | null;
        key: string | null;
        value: string;
        headers: Record<string, string>;
        size: number;
        valueTruncated: boolean;
      }>) => void;
      onDone: (total: number) => void;
      onError: (message: string) => void;
    },
  ): Promise<void> {
    type StreamItem = { partition: number; offset: number; timestamp: number | null; key: string | null; value: string; headers: Record<string, string>; size: number; valueTruncated: boolean };
    type StreamEvent =
      | { event: 'batch'; items: StreamItem[] }
      | { event: 'done'; total: number }
      | { event: 'error'; message: string };
    const channel = new Channel<StreamEvent>();
    channel.onmessage = (msg) => {
      if (msg.event === 'batch') handlers.onBatch(msg.items);
      else if (msg.event === 'done') handlers.onDone(msg.total);
      else if (msg.event === 'error') handlers.onError(msg.message);
    };
    await invoke('kafka_fetch_messages_stream', { connectionId, topicName, assignments, maxMessages, maxResults, keyword, previewCap, startTimestamp, endTimestamp, channel });
  },

  // 取单条消息全文（列表回传的是 value 预览，展开行时调此取完整 value）
  async fetchOne(
    connectionId: string,
    topicName: string,
    partition: number,
    offset: number,
  ): Promise<ApiResponse<{ value: string; size: number } | null>> {
    return invoke('kafka_fetch_one', { connectionId, topicName, partition, offset });
  },

  // 发送消息
  async produceMessage(connectionId: string, topicName: string, key: string | null, value: string, partition: number | null, headers?: Record<string, string>): Promise<ApiResponse> {
    return invoke('kafka_produce_message', { connectionId, topicName, key, value, partition, headers });
  },
};
