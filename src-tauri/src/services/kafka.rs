use rdkafka::config::ClientConfig;
use rdkafka::consumer::{BaseConsumer, Consumer};
use rdkafka::producer::{FutureProducer, FutureRecord};
use rdkafka::admin::{AdminClient, AdminOptions, NewTopic, ResourceSpecifier, TopicReplication};
use rdkafka::Offset;
use rdkafka::Message;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use thiserror::Error;
use std::time::Duration;

#[derive(Error, Debug)]
pub enum KafkaError {
    #[error("Connection failed: {0}")]
    ConnectionError(String),
    #[error("Topic error: {0}")]
    TopicError(String),
    #[error("Message error: {0}")]
    MessageError(String),
    #[error("Connection not found: {0}")]
    NotFound(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KafkaConfig {
    pub id: String,
    pub name: String,
    pub brokers: String,
    pub auth_type: String, // "none", "sasl_plain", "sasl_scram_sha256", "sasl_scram_sha512"
    pub username: Option<String>,
    pub password: Option<String>,
    pub ssl: bool,
}

pub struct KafkaConnection {
    pub config: KafkaConfig,
    // 懒初始化：连接时只存 config（瞬时），客户端在首次用到时才建，避免连接卡顿
    // 包 Arc 以便跨并行任务共享（消息数量按 topic 并行拉取）
    base_consumer: tokio::sync::OnceCell<Arc<BaseConsumer>>,
    producer: tokio::sync::OnceCell<Arc<FutureProducer>>,
    admin: tokio::sync::OnceCell<Arc<AdminClient<rdkafka::client::DefaultClientContext>>>,
}

fn build_client_config(config: &KafkaConfig) -> ClientConfig {
    let mut cc = ClientConfig::new();
    cc.set("bootstrap.servers", &config.brokers);
    // 仅用 BaseConsumer（无 group 管理），不设 group.id，避免创建时阻塞等待 group 协调器
    cc.set("auto.offset.reset", "earliest");
    cc.set("api.version.request.timeout.ms", "3000");
    cc.set("metadata.request.timeout.ms", "3000");

    match config.auth_type.as_str() {
        "sasl_plain" => {
            cc.set("security.protocol", "SASL_SSL");
            cc.set("sasl.mechanism", "PLAIN");
            if let (Some(user), Some(pass)) = (&config.username, &config.password) {
                cc.set("sasl.username", user);
                cc.set("sasl.password", pass);
            }
        }
        "sasl_scram_sha256" => {
            cc.set("security.protocol", "SASL_SSL");
            cc.set("sasl.mechanism", "SCRAM-SHA-256");
            if let (Some(user), Some(pass)) = (&config.username, &config.password) {
                cc.set("sasl.username", user);
                cc.set("sasl.password", pass);
            }
        }
        "sasl_scram_sha512" => {
            cc.set("security.protocol", "SASL_SSL");
            cc.set("sasl.mechanism", "SCRAM-SHA-512");
            if let (Some(user), Some(pass)) = (&config.username, &config.password) {
                cc.set("sasl.username", user);
                cc.set("sasl.password", pass);
            }
        }
        _ => {}
    }

    if config.ssl && config.auth_type == "none" {
        cc.set("security.protocol", "SSL");
    }
    cc
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KafkaTopicInfo {
    pub name: String,
    pub partitions: u32,
    pub replication_factor: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KafkaPartitionInfo {
    pub id: i32,
    pub leader: i32,
    pub replicas: Vec<i32>,
    pub isr: Vec<i32>,
    pub start_offset: i64,
    pub end_offset: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KafkaTopicDetail {
    pub name: String,
    pub partitions: Vec<KafkaPartitionInfo>,
    pub configs: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KafkaMessage {
    #[serde(skip)]
    pub topic: String,
    pub partition: i32,
    pub offset: i64,
    pub key: Option<String>,
    pub value: String,
    pub timestamp: Option<i64>,
    pub headers: Vec<(String, String)>,
    /// payload 原始字节数（value 可能被截断成预览，size 反映真实大小）
    pub size: usize,
    /// value 是否被截断为预览（true 表示前端展开时需调 kafka_fetch_one 取全文）
    pub value_truncated: bool,
}

impl KafkaConnection {
    /// 连接瞬时返回：只存 config，客户端懒初始化
    pub fn new(config: KafkaConfig) -> Self {
        Self {
            config,
            base_consumer: tokio::sync::OnceCell::new(),
            producer: tokio::sync::OnceCell::new(),
            admin: tokio::sync::OnceCell::new(),
        }
    }

    /// consumer 的客户端配置：group.id（assign 前置条件，不触发组协调）、关闭自动提交、
    /// fetch.wait 300ms、单条上限 10MB。base_consumer（共享）与 fresh_consumer（每查询新建）复用。
    fn consumer_client_config(&self) -> ClientConfig {
        let mut cc = build_client_config(&self.config);
        cc.set("group.id", format!("omni-consumer-{}", self.config.id));
        cc.set("enable.auto.commit", "false");
        cc.set("enable.auto.offset.store", "false");
        cc.set("fetch.wait.max.ms", "300");
        cc.set("fetch.message.max.bytes", "10485760");
        cc
    }

    /// 每次查询新建一个全新 BaseConsumer：彻底无状态，assign + 首次 poll 即可拿到数据，
    /// 不存在共享 consumer 的"assign 不重定位 / seek(Beginning) 逐分区 ListOffsets 慢"等问题。
    fn fresh_consumer(&self) -> Result<BaseConsumer, KafkaError> {
        self.consumer_client_config()
            .create::<BaseConsumer>()
            .map_err(|e| KafkaError::ConnectionError(e.to_string()))
    }

    async fn base_consumer(&self) -> Result<Arc<BaseConsumer>, KafkaError> {
        Ok(self.base_consumer.get_or_try_init(|| {
            let cc = self.consumer_client_config();
            async move {
                cc.create::<BaseConsumer>()
                    .map(Arc::new)
                    .map_err(|e| KafkaError::ConnectionError(e.to_string()))
            }
        }).await?.clone())
    }

    async fn producer(&self) -> Result<Arc<FutureProducer>, KafkaError> {
        Ok(self.producer.get_or_try_init(|| {
            let cc = build_client_config(&self.config);
            async move {
                cc.create::<FutureProducer>()
                    .map(Arc::new)
                    .map_err(|e| KafkaError::ConnectionError(e.to_string()))
            }
        }).await?.clone())
    }

    async fn admin(&self) -> Result<Arc<AdminClient<rdkafka::client::DefaultClientContext>>, KafkaError> {
        Ok(self.admin.get_or_try_init(|| {
            let cc = build_client_config(&self.config);
            async move {
                cc.create::<AdminClient<rdkafka::client::DefaultClientContext>>()
                    .map(Arc::new)
                    .map_err(|e| KafkaError::ConnectionError(e.to_string()))
            }
        }).await?.clone())
    }

    pub async fn list_topics(&self) -> Result<Vec<KafkaTopicInfo>, KafkaError> {
        let consumer = self.base_consumer().await?;
        let metadata = consumer.fetch_metadata(None, Duration::from_secs(5))
            .map_err(|e| KafkaError::TopicError(e.to_string()))?;

        let topics = metadata.topics().iter().map(|t| {
            let replication_factor = t.partitions().first()
                .map(|p| p.replicas().len() as u32)
                .unwrap_or(0);
            KafkaTopicInfo {
                name: t.name().to_string(),
                partitions: t.partitions().len() as u32,
                replication_factor,
            }
        }).collect();

        Ok(topics)
    }

    pub async fn get_topic_detail(&self, topic: &str) -> Result<KafkaTopicDetail, KafkaError> {
        let consumer = self.base_consumer().await?;
        let metadata = consumer.fetch_metadata(Some(topic), Duration::from_secs(5))
            .map_err(|e| KafkaError::TopicError(e.to_string()))?;
        let mt = metadata.topics().iter()
            .find(|t| t.name() == topic)
            .ok_or_else(|| KafkaError::NotFound(topic.to_string()))?;

        // 提取 owned 分区元数据后尽早释放 metadata 借用（含裸指针，非 Send）
        let part_meta: Vec<(i32, i32, Vec<i32>, Vec<i32>)> = mt.partitions().iter()
            .map(|p| (p.id(), p.leader(), p.replicas().to_vec(), p.isr().to_vec()))
            .collect();
        drop(metadata);

        let mut partitions = Vec::with_capacity(part_meta.len());
        for (id, leader, replicas, isr) in part_meta {
            let (start_offset, end_offset) = consumer
                .fetch_watermarks(topic, id, Duration::from_secs(5))
                .unwrap_or((0, 0));
            partitions.push(KafkaPartitionInfo {
                id, leader, replicas, isr, start_offset, end_offset,
            });
        }

        let configs = self.fetch_topic_configs(topic).await.unwrap_or_default();

        Ok(KafkaTopicDetail {
            name: topic.to_string(),
            partitions,
            configs,
        })
    }

    async fn fetch_topic_configs(&self, topic: &str) -> Result<HashMap<String, String>, KafkaError> {
        let admin = self.admin().await?;
        let opts = AdminOptions::new().request_timeout(Some(Duration::from_secs(10)));
        let resources = [ResourceSpecifier::Topic(topic)];
        let results = admin.describe_configs(&resources, &opts)
            .await
            .map_err(|e| KafkaError::TopicError(e.to_string()))?;
        let mut configs = HashMap::new();
        for res in results {
            if let Ok(cfg) = res {
                for entry in cfg.entries {
                    if let Some(v) = entry.value {
                        configs.insert(entry.name, v);
                    }
                }
            }
        }
        Ok(configs)
    }

    pub async fn create_topic(
        &self,
        name: &str,
        partitions: i32,
        replication: i32,
        configs: &HashMap<String, String>,
    ) -> Result<(), KafkaError> {
        let mut topic = NewTopic::new(name, partitions, TopicReplication::Fixed(replication));
        for (k, v) in configs {
            topic = topic.set(k.as_str(), v.as_str());
        }
        let options = AdminOptions::new().operation_timeout(Some(Duration::from_secs(10)));

        let admin = self.admin().await?;
        admin.create_topics(&[topic], &options)
            .await
            .map_err(|e| KafkaError::TopicError(e.to_string()))?;

        Ok(())
    }

    pub async fn delete_topic(&self, name: &str) -> Result<(), KafkaError> {
        let options = AdminOptions::new().operation_timeout(Some(Duration::from_secs(10)));

        let admin = self.admin().await?;
        admin.delete_topics(&[name], &options)
            .await
            .map_err(|e| KafkaError::TopicError(e.to_string()))?;

        Ok(())
    }

    /// 拉取消息。`assignments` 为 (partition, start_offset) 列表，支持多分区一次性查询；
    /// `start_offset` 约定：-1 = Beginning（最早，retention 安全），-2 = End，>=0 = 显式 offset。
    /// 传空表示查全部分区（用 Beginning）。`max_messages` 为跨分区总条数上限。
    pub async fn fetch_messages(
        &self,
        topic: &str,
        assignments: &[(i32, i64)],
        max_messages: u32,
    ) -> Result<Vec<KafkaMessage>, KafkaError> {
        let consumer = self.base_consumer().await?;

        // 解析 offset 哨兵 → rdkafka Offset
        fn to_offset(o: i64) -> Offset {
            match o {
                -1 => Offset::Beginning,
                -2 => Offset::End,
                n => Offset::Offset(n),
            }
        }

        // 空列表 → 全部分区，用 Beginning（需先取 metadata 拿到分区列表）
        let mut tp_map = HashMap::new();
        if assignments.is_empty() {
            let metadata = consumer.fetch_metadata(Some(topic), Duration::from_secs(5))
                .map_err(|e| KafkaError::TopicError(e.to_string()))?;
            let mt = metadata.topics().iter()
                .find(|t| t.name() == topic)
                .ok_or_else(|| KafkaError::NotFound(topic.to_string()))?;
            for p in mt.partitions() {
                tp_map.insert((topic.to_string(), p.id()), Offset::Beginning);
            }
            drop(metadata);
        } else {
            for &(partition, start_offset) in assignments {
                tp_map.insert((topic.to_string(), partition), to_offset(start_offset));
            }
        }

        if tp_map.is_empty() {
            return Ok(Vec::new());
        }

        let tp = rdkafka::TopicPartitionList::from_topic_map(&tp_map)
            .map_err(|e| KafkaError::MessageError(e.to_string()))?;

        consumer.assign(&tp)
            .map_err(|e| KafkaError::MessageError(e.to_string()))?;

        // assign() 对已分配过的分区不会可靠重定位（尤其向低 offset 跳时），显式 seek 强制定位，
        // 否则切换条件/调大窗口后首次 poll 可能返回 None → 0 条消息。seek 失败不中断查询。
        for ((tname, pid), off) in &tp_map {
            let _ = consumer.seek(tname, *pid, *off, Duration::from_secs(5));
        }

        let mut messages = Vec::new();
        // 拉取节奏：首条之前 broker 还在建 fetch 链路，给久一点；一旦拿到数据，
        // 后续只用短超时排空已缓冲的消息，None 即止。这样把"取完最后一条后还要干等"
        // 从 5s 降到 800ms，整体查询从 ~5s+ 降到亚秒级（视数据量）。
        // 800ms > fetch.max.wait.ms(300ms)，足够等下一批；若 800ms 内无新消息即视为取完。
        let initial_timeout = Duration::from_secs(3);
        let drain_timeout = Duration::from_millis(800);
        let mut got_any = false;

        while (messages.len() as u32) < max_messages {
            let t = if got_any { drain_timeout } else { initial_timeout };
            match consumer.poll(t) {
                Some(Ok(msg)) => {
                    got_any = true;
                    let key = msg.key().and_then(|k| String::from_utf8(k.to_vec()).ok());
                    let payload_len = msg.payload().map(|p| p.len()).unwrap_or(0);
                    let mut value = msg.payload()
                        .and_then(|p| String::from_utf8(p.to_vec()).ok())
                        .unwrap_or_default();
                    // 大消息截断：单条 value 最多保留 VALUE_DISPLAY_CAP 字节用于展示，
                    // 避免 IPC 传输 + 前端渲染巨型字符串导致列表卡死/不显示。真实大小通过 size 字段给出。
                    const VALUE_DISPLAY_CAP: usize = 65536;
                    if value.len() > VALUE_DISPLAY_CAP {
                        let mut cut = VALUE_DISPLAY_CAP;
                        while cut > 0 && !value.is_char_boundary(cut) { cut -= 1; }
                        value.truncate(cut);
                    }
                    let timestamp = msg.timestamp().to_millis();

                    messages.push(KafkaMessage {
                        topic: msg.topic().to_string(),
                        partition: msg.partition(),
                        offset: msg.offset(),
                        key,
                        value,
                        timestamp,
                        headers: Vec::new(),
                        size: payload_len,
                        value_truncated: false,
                    });
                }
                Some(Err(e)) => {
                    return Err(KafkaError::MessageError(e.to_string()));
                }
                None => break,
            }
        }

        Ok(messages)
    }

    /// 流式拉取消息：每凑满 `batch_size` 条就通过 `on_batch` 回调吐出一批，
    /// 避免一次性把上万条消息序列化成单个巨型 IPC 响应（WebView2 大响应会挂起/丢失）。
    /// 整个阻塞 poll 循环在 spawn_blocking 里跑，不占用 tokio 异步线程。
    ///
    /// - `max_messages`：扫描硬上限（防止关键词无匹配时无限扫描整个 topic）。
    /// - `max_results`：收集目标条数。无关键词时 = max_messages；有关键词时为用户要的命中数，
    ///   命中达此值即提前停止，避免拉满整个窗口。
    /// - `keyword`：可选关键词，后端就地过滤（value 或 key 包含，大小写不敏感），只回传匹配项。
    /// - `preview_cap`：value 预览截断字节（0 = 不截断回传全文）。列表只回传预览，展开再取全文。
    /// 返回实际回传的条数（命中数）。
    pub async fn fetch_messages_batched<F>(
        &self,
        topic: &str,
        assignments: &[(i32, i64)],
        max_messages: u32,
        max_results: u32,
        keyword: Option<String>,
        preview_cap: usize,
        batch_size: usize,
        start_timestamp: Option<i64>,
        end_timestamp: Option<i64>,
        mut on_batch: F,
    ) -> Result<usize, KafkaError>
    where
        F: FnMut(Vec<KafkaMessage>) -> Result<(), KafkaError> + Send + 'static,
    {
        let consumer = self.fresh_consumer()?;
        let topic = topic.to_string();
        let assignments = assignments.to_vec();
        let batch_size = batch_size.max(1);
        let kw_lower = keyword.map(|k| k.to_lowercase());
        let preview_cap = preview_cap.max(1);

        let total = tokio::task::spawn_blocking(move || -> Result<usize, KafkaError> {
            fn to_offset(o: i64) -> Offset {
                match o {
                    -1 => Offset::Beginning,
                    -2 => Offset::End,
                    n => Offset::Offset(n),
                }
            }

            // 先拉 metadata 强制建立连接 + 校验 topic 存在。全新 consumer 首次 poll 前若未连接，
            // 首个 poll(3s) 可能在连接建立前返回 None → 0 条消息。先 fetch_metadata 把连接建好。
            let metadata = consumer.fetch_metadata(Some(&topic), Duration::from_secs(10))
                .map_err(|e| KafkaError::TopicError(e.to_string()))?;
            let mt = metadata.topics().iter()
                .find(|t| t.name() == topic)
                .ok_or_else(|| KafkaError::NotFound(topic.clone()))?;
            let valid_pids: Vec<i32> = mt.partitions().iter().map(|p| p.id()).collect();
            drop(metadata);

            // 时间区间模式：优先用 offsets_for_times 把每个分区定位到第一条 timestamp >= start_ts
            // 的消息 offset（高效，不用从头扫）。但该 API 在某些 consumer/集群状态下可能解析不出
            // 任何分区（返回空），此时兜底从 Beginning 扫，靠 poll 循环里的 start_ts 过滤跳过旧消息。
            let mut tp_map = HashMap::new();
            if let Some(start_ts) = start_timestamp {
                let mut tpl = rdkafka::TopicPartitionList::with_capacity(valid_pids.len());
                for pid in &valid_pids {
                    let _ = tpl.add_partition_offset(&topic, *pid, Offset::Offset(start_ts));
                }
                if let Ok(resolved) = consumer.offsets_for_times(tpl, Duration::from_secs(10)) {
                    for elem in resolved.elements() {
                        if elem.error().is_err() { continue; }
                        let pid = elem.partition();
                        match elem.offset() {
                            Offset::Offset(n) if n >= 0 => {
                                tp_map.insert((topic.clone(), pid), Offset::Offset(n));
                            }
                            _ => {}
                        }
                    }
                }
                // 兜底：offsets_for_times 没解析出任何分区 → 从 Beginning 扫，靠 start_ts 过滤
                if tp_map.is_empty() {
                    eprintln!("[kafka] fetch batched: offsets_for_times yielded nothing, fallback to Beginning + start_ts filter (topic={})", topic);
                    for pid in &valid_pids {
                        tp_map.insert((topic.clone(), *pid), Offset::Beginning);
                    }
                }
            } else if assignments.is_empty() {
                for pid in &valid_pids {
                    tp_map.insert((topic.clone(), *pid), Offset::Beginning);
                }
            } else {
                for &(partition, start_offset) in &assignments {
                    tp_map.insert((topic.clone(), partition), to_offset(start_offset));
                }
            }

            if tp_map.is_empty() {
                eprintln!("[kafka] fetch batched: empty assignment for topic={} start_ts={:?} end_ts={:?}",
                    topic, start_timestamp, end_timestamp);
                return Ok(0);
            }

            let tp = rdkafka::TopicPartitionList::from_topic_map(&tp_map)
                .map_err(|e| KafkaError::MessageError(e.to_string()))?;
            consumer.assign(&tp)
                .map_err(|e| KafkaError::MessageError(e.to_string()))?;

            eprintln!("[kafka] fetch batched: topic={} partitions={} scanCap={} target={} kw={} preview={} startTs={:?} endTs={:?} assigned",
                topic, tp_map.len(), max_messages, max_results, kw_lower.is_some(), preview_cap, start_timestamp, end_timestamp);

            let initial_timeout = Duration::from_secs(3);
            // 排空尾延迟：大窗口历史扫描时 broker 跨段/跨分区读下一批可能 >800ms，
            // 用 1.5s × 2 次连续静默 ≈ 3s 判定取完（覆盖跨段间隔同时不至 9s 空等）；
            // 小窗口保持 800ms/1 次快速排空。
            let (drain_timeout, drain_none_limit) = if max_messages > 5000 {
                (Duration::from_millis(1500), 2u32)
            } else {
                (Duration::from_millis(800), 1u32)
            };
            let mut got_any = false;
            let mut empty_polls: u32 = 0;
            let mut drain_nones: u32 = 0;
            const MAX_EMPTY_POLLS: u32 = 5; // 首条前最多空等 5×3s≈15s，覆盖慢连接/seek 预热
            let mut buffer: Vec<KafkaMessage> = Vec::new();
            let mut scanned: usize = 0usize;   // 已扫描原始条数（含被关键词过滤掉的）
            let mut matched: usize = 0usize;   // 实际回传条数
            let target = (max_results as usize).max(1);
            let scan_cap = max_messages as usize;

            // 时间区间上界：每个分区消息时间戳单调递增，一旦某分区出现 timestamp > end_ts，
            // 该分区后续全部越界 → 标记完成并跳过；所有分区完成即提前结束扫描。
            let mut finished_pids: std::collections::HashSet<i32> = std::collections::HashSet::new();
            let assigned_count = tp_map.len();

            while matched < target && scanned < scan_cap {
                let t = if got_any { drain_timeout } else { initial_timeout };
                match consumer.poll(t) {
                    Some(Ok(msg)) => {
                        got_any = true;
                        empty_polls = 0;
                        drain_nones = 0;
                        scanned += 1;
                        // 时间区间下界：timestamp < start_ts 的消息跳过（不缓冲、不计命中）。
                        // offsets_for_times 命中时这步是冗余安全网；兜底从 Beginning 扫时靠它跳过旧数据。
                        if let Some(sts) = start_timestamp {
                            if let Some(ts) = msg.timestamp().to_millis() {
                                if ts < sts {
                                    continue;
                                }
                            }
                        }
                        // 时间区间上界过滤：超出 end_ts 的分区标记完成并跳过（不缓冲、不计命中）
                        if let Some(end_ts) = end_timestamp {
                            if let Some(ts) = msg.timestamp().to_millis() {
                                if ts > end_ts {
                                    finished_pids.insert(msg.partition());
                                    if finished_pids.len() >= assigned_count {
                                        break;
                                    }
                                    continue;
                                }
                            }
                        }
                        let key = msg.key().and_then(|k| String::from_utf8(k.to_vec()).ok());
                        let payload_len = msg.payload().map(|p| p.len()).unwrap_or(0);
                        let value_full = msg.payload()
                            .and_then(|p| String::from_utf8(p.to_vec()).ok())
                            .unwrap_or_default();

                        // C2：关键词就地过滤（value 或 key 包含，大小写不敏感），不匹配直接跳过
                        if let Some(kw) = &kw_lower {
                            let value_hit = value_full.to_lowercase().contains(kw.as_str());
                            let key_hit = key.as_ref()
                                .map(|k| k.to_lowercase().contains(kw.as_str()))
                                .unwrap_or(false);
                            if !value_hit && !key_hit {
                                continue;
                            }
                        }

                        // C1：value 截断为预览（够列表显示），全文由展开时 kafka_fetch_one 取
                        let (value_sent, value_truncated) =
                            if value_full.len() > preview_cap {
                                let mut cut = preview_cap;
                                while cut > 0 && !value_full.is_char_boundary(cut) { cut -= 1; }
                                (value_full[..cut].to_string(), true)
                            } else {
                                (value_full, false)
                            };

                        let timestamp = msg.timestamp().to_millis();
                        buffer.push(KafkaMessage {
                            topic: String::new(),
                            partition: msg.partition(),
                            offset: msg.offset(),
                            key,
                            value: value_sent,
                            timestamp,
                            headers: Vec::new(),
                            size: payload_len,
                            value_truncated,
                        });
                        matched += 1;
                        if buffer.len() >= batch_size {
                            let batch = std::mem::take(&mut buffer);
                            on_batch(batch)?;
                        }
                    }
                    Some(Err(e)) => {
                        eprintln!("[kafka] fetch batched: poll error: {}", e);
                        return Err(KafkaError::MessageError(e.to_string()));
                    }
                    None => {
                        if !got_any {
                            // 首条前：重试，覆盖慢连接/预热
                            empty_polls += 1;
                            if empty_polls >= MAX_EMPTY_POLLS {
                                eprintln!("[kafka] fetch batched: no data after {} empty polls (topic={})", empty_polls, topic);
                                break;
                            }
                        } else {
                            // 排空阶段：连续 N 次静默才判定取完，跨过跨段/跨分区的瞬时间隔
                            drain_nones += 1;
                            if drain_nones >= drain_none_limit {
                                break;
                            }
                        }
                    }
                }
            }
            if !buffer.is_empty() {
                on_batch(buffer)?;
            }
            eprintln!("[kafka] fetch batched: done scanned={} matched={}", scanned, matched);
            Ok(matched)
        })
        .await
        .map_err(|e| KafkaError::MessageError(e.to_string()))??;

        Ok(total)
    }

    /// 按 (topic, partition, offset) 取单条消息全文。列表回传的是 value 预览，
    /// 展开行时前端调此方法取完整 value（不截断）。找不到返回 None。
    pub async fn fetch_one(
        &self,
        topic: &str,
        partition: i32,
        offset: i64,
    ) -> Result<Option<KafkaMessage>, KafkaError> {
        let consumer = self.fresh_consumer()?;
        let topic_owned = topic.to_string();
        let result = tokio::task::spawn_blocking(move || -> Result<Option<KafkaMessage>, KafkaError> {
            // 先拉 metadata 强制建立连接 + 校验 topic 存在。全新 consumer 首次 poll 前若未连接，
            // 首个 poll 可能在连接建立前返回 None → 取不到全文。先 fetch_metadata 把连接建好。
            let metadata = consumer.fetch_metadata(Some(&topic_owned), Duration::from_secs(10))
                .map_err(|e| KafkaError::TopicError(e.to_string()))?;
            let mt = metadata.topics().iter()
                .find(|t| t.name() == topic_owned)
                .ok_or_else(|| KafkaError::NotFound(topic_owned.clone()))?;
            if !mt.partitions().iter().any(|p| p.id() == partition) {
                return Ok(None);
            }
            drop(metadata);

            let mut tp_map = HashMap::new();
            tp_map.insert((topic_owned.clone(), partition), Offset::Offset(offset));
            let tp = rdkafka::TopicPartitionList::from_topic_map(&tp_map)
                .map_err(|e| KafkaError::MessageError(e.to_string()))?;
            consumer.assign(&tp)
                .map_err(|e| KafkaError::MessageError(e.to_string()))?;
            let _ = consumer.seek(topic_owned.as_str(), partition, Offset::Offset(offset), Duration::from_secs(5));
            // 首条给 3s 等 fetch 链路建立；seek 已定位到 offset，返回首条匹配分区的消息。
            // 最多重试几次空 poll 覆盖连接预热。放宽 offset 严格相等以应对 compaction/retention 边界。
            for _ in 0..5u32 {
                if let Some(Ok(msg)) = consumer.poll(Duration::from_secs(3)) {
                    if msg.partition() == partition {
                        let key = msg.key().and_then(|k| String::from_utf8(k.to_vec()).ok());
                        let payload_len = msg.payload().map(|p| p.len()).unwrap_or(0);
                        let value = msg.payload()
                            .and_then(|p| String::from_utf8(p.to_vec()).ok())
                            .unwrap_or_default();
                        let timestamp = msg.timestamp().to_millis();
                        return Ok(Some(KafkaMessage {
                            topic: String::new(),
                            partition: msg.partition(),
                            offset: msg.offset(),
                            key,
                            value,
                            timestamp,
                            headers: Vec::new(),
                            size: payload_len,
                            value_truncated: false,
                        }));
                    }
                }
            }
            Ok(None)
        })
        .await
        .map_err(|e| KafkaError::MessageError(e.to_string()))??;
        Ok(result)
    }

    pub async fn produce_message(
        &self,
        topic: &str,
        key: Option<&str>,
        value: &str,
        partition: Option<i32>,
    ) -> Result<(), KafkaError> {
        let mut record = FutureRecord::to(topic);
        
        if let Some(k) = key {
            record = record.key(k);
        }
        record = record.payload(value);
        
        if let Some(p) = partition {
            record = record.partition(p);
        }
        
        let producer = self.producer().await?;
        producer.send(record, Duration::from_secs(5))
            .await
            .map_err(|(e, _)| KafkaError::MessageError(e.to_string()))?;

        Ok(())
    }
}
