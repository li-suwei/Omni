use tauri::State;
use tauri::ipc::Channel;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use crate::services::connection_pool::ConnectionPool;
use crate::services::kafka::{KafkaConfig, KafkaConnection, KafkaTopicInfo, KafkaTopicDetail, KafkaMessage, KafkaError};

#[derive(Serialize)]
pub struct ApiResponse<T: Serialize> {
    pub success: bool,
    pub data: Option<T>,
    pub message: Option<String>,
}

fn success<T: Serialize>(data: T) -> Result<ApiResponse<T>, String> {
    Ok(ApiResponse { success: true, data: Some(data), message: None })
}

fn error<T: Serialize>(msg: String) -> Result<ApiResponse<T>, String> {
    Ok(ApiResponse { success: false, data: None, message: Some(msg) })
}

#[derive(Deserialize)]
pub struct CreateTopicRequest {
    pub connection_id: String,
    pub name: String,
    pub partitions: i32,
    pub replication: i32,
}

#[derive(Deserialize)]
pub struct DeleteTopicRequest {
    pub connection_id: String,
    pub name: String,
}

#[derive(Deserialize)]
pub struct FetchMessagesRequest {
    pub connection_id: String,
    pub topic: String,
    pub partition: i32,
    pub start_offset: i64,
    pub max_messages: u32,
}

/// 单个分区的查询指派：partition id + 起始 offset（哨兵：-1=最早, -2=最新末尾, >=0=显式）。
/// 前端选"全部分区"时传多元素列表；选具体分区时传单元素。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartitionAssignment {
    pub partition: i32,
    pub start_offset: i64,
}

#[derive(Deserialize)]
pub struct ProduceMessageRequest {
    pub connection_id: String,
    pub topic: String,
    pub key: Option<String>,
    pub value: String,
    pub partition: Option<i32>,
}

#[tauri::command]
pub async fn kafka_test_connection(config: KafkaConfig) -> Result<ApiResponse<String>, String> {
    let conn = KafkaConnection::new(config);
    match conn.list_topics().await {
        Ok(_) => success("Connection successful".to_string()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn kafka_connect(
    pool: State<'_, ConnectionPool>,
    config: KafkaConfig,
) -> Result<ApiResponse<String>, String> {
    let id = config.id.clone();
    let conn = KafkaConnection::new(config);
    // 连接瞬时返回：只存 config，客户端与 metadata 都按需懒加载，topic 列表渐进式渲染
    pool.kafka.write().await.insert(id.clone(), Arc::new(conn));
    success(id)
}

#[tauri::command]
pub async fn kafka_disconnect(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
) -> Result<ApiResponse<()>, String> {
    // 取出 Arc 后立即释放写锁；连接的实际析构（离组/flush）放后台，不阻塞命令返回
    let conn = pool.kafka.write().await.remove(&connection_id);
    if let Some(conn) = conn {
        tokio::spawn(async move { drop(conn); });
    }
    success(())
}

#[tauri::command]
pub async fn kafka_list_topics(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
) -> Result<ApiResponse<Vec<KafkaTopicInfo>>, String> {
    // 仅短暂持读锁取出 Arc 克隆，随即释放；慢水位查询在锁外进行，
    // 不阻塞 disconnect/reconnect 的写锁
    let conn = {
        let pool = pool.kafka.read().await;
        pool.get(&connection_id).cloned()
    };
    match conn {
        Some(conn) => match conn.list_topics().await {
            Ok(topics) => success(topics),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn kafka_create_topic(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
    partitions: i32,
    replication_factor: i32,
    configs: Option<HashMap<String, String>>,
) -> Result<ApiResponse<()>, String> {
    let pool = pool.kafka.read().await;
    match pool.get(&connection_id) {
        Some(conn) => match conn.create_topic(&topic_name, partitions, replication_factor, &configs.unwrap_or_default()).await {
            Ok(_) => success(()),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn kafka_delete_topic(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
) -> Result<ApiResponse<()>, String> {
    let pool = pool.kafka.read().await;
    match pool.get(&connection_id) {
        Some(conn) => match conn.delete_topic(&topic_name).await {
            Ok(_) => success(()),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn kafka_get_topic_detail(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
) -> Result<ApiResponse<KafkaTopicDetail>, String> {
    let conn = {
        let pool = pool.kafka.read().await;
        pool.get(&connection_id).cloned()
    };
    match conn {
        Some(conn) => match conn.get_topic_detail(&topic_name).await {
            Ok(detail) => success(detail),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn kafka_fetch_messages(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
    assignments: Vec<PartitionAssignment>,
    max_messages: u32,
) -> Result<ApiResponse<Vec<KafkaMessage>>, String> {
    let conn = {
        let pool = pool.kafka.read().await;
        pool.get(&connection_id).cloned()
    };
    match conn {
        Some(conn) => {
            let pairs: Vec<(i32, i64)> = assignments.into_iter()
                .map(|a| (a.partition, a.start_offset))
                .collect();
            match conn.fetch_messages(&topic_name, &pairs, max_messages).await {
                Ok(messages) => success(messages),
                Err(e) => error(e.to_string()),
            }
        }
        None => error("Connection not found".to_string()),
    }
}

/// 流式查询消息事件：Batch 分批推送消息，Done 在所有 Batch 之后发送（保证前端 onDone 触发时
/// 批次已到齐），Error 表示出错。用 Done 做完成信号，避免 invoke 返回先于 Channel 批次投递的竞态。
#[derive(Serialize, Clone)]
#[serde(tag = "event", rename_all = "camelCase")]
pub enum KafkaStreamEvent {
    Batch { items: Vec<KafkaMessage> },
    Done { total: u32 },
    Error { message: String },
}

#[tauri::command]
pub async fn kafka_fetch_messages_stream(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
    assignments: Vec<PartitionAssignment>,
    max_messages: u32,
    max_results: u32,
    keyword: Option<String>,
    preview_cap: u32,
    start_timestamp: Option<i64>,
    end_timestamp: Option<i64>,
    channel: Channel<KafkaStreamEvent>,
) -> Result<(), String> {
    let conn = {
        let pool = pool.kafka.read().await;
        pool.get(&connection_id).cloned()
    };
    let conn = match conn {
        Some(c) => c,
        None => {
            let _ = channel.send(KafkaStreamEvent::Error { message: "Connection not found".to_string() });
            return Ok(());
        }
    };
    let pairs: Vec<(i32, i64)> = assignments.into_iter()
        .map(|a| (a.partition, a.start_offset))
        .collect();
    let ch = channel.clone();
    let result = conn.fetch_messages_batched(
        &topic_name, &pairs, max_messages, max_results, keyword, preview_cap as usize, 1000,
        start_timestamp, end_timestamp,
        move |batch| {
            ch.send(KafkaStreamEvent::Batch { items: batch })
                .map_err(|e| KafkaError::MessageError(e.to_string()))
        },
    ).await;
    match result {
        Ok(total) => {
            let _ = channel.send(KafkaStreamEvent::Done { total: total as u32 });
            Ok(())
        }
        Err(e) => {
            let _ = channel.send(KafkaStreamEvent::Error { message: e.to_string() });
            Ok(())
        }
    }
}

/// 取单条消息全文（列表回传的是 value 预览，展开行时调此取完整 value）
#[tauri::command]
pub async fn kafka_fetch_one(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
    partition: i32,
    offset: i64,
) -> Result<ApiResponse<Option<KafkaMessage>>, String> {
    let conn = {
        let pool = pool.kafka.read().await;
        pool.get(&connection_id).cloned()
    };
    match conn {
        Some(conn) => match conn.fetch_one(&topic_name, partition, offset).await {
            Ok(msg) => success(msg),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn kafka_produce_message(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic_name: String,
    key: Option<String>,
    value: String,
    partition: Option<i32>,
) -> Result<ApiResponse<()>, String> {
    let pool = pool.kafka.read().await;
    match pool.get(&connection_id) {
        Some(conn) => {
            match conn.produce_message(
                &topic_name,
                key.as_deref(),
                &value,
                partition,
            ).await {
                Ok(_) => success(()),
                Err(e) => error(e.to_string()),
            }
        }
        None => error("Connection not found".to_string()),
    }
}
