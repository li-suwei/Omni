use tauri::State;
use serde::{Deserialize, Serialize};
use crate::services::connection_pool::ConnectionPool;
use crate::services::redis::{RedisConfig, RedisConnection, parse_command_line};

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

/// 从连接池里 clone 出一条连接并立刻释放锁。
/// 关键：不在持锁期间做异步 Redis 往返，否则 scan_keys(每 key TYPE+TTL 共上千次往返)
/// 会长时间独占写锁，导致 disconnect / executeCommand 等其它命令排队卡死。
async fn get_conn(
    pool: &State<'_, ConnectionPool>,
    connection_id: &str,
) -> Result<RedisConnection, String> {
    let guard = pool.redis.read().await;
    guard
        .get(connection_id)
        .cloned()
        .ok_or_else(|| "Connection not found".to_string())
}

/// SCAN 返回的单个 key 信息（前端 KeyItem 契约：key/type/ttl）。
#[derive(Serialize)]
pub struct KeyInfo {
    pub key: String,
    #[serde(rename = "type")]
    pub r#type: String,
    pub ttl: i64,
}

#[derive(Serialize)]
pub struct ScanKeysResult {
    pub keys: Vec<KeyInfo>,
    pub cursor: u64,
}

/// redis_get_value 返回值（前端契约：type/value/ttl）。
#[derive(Serialize)]
pub struct KeyValueResult {
    #[serde(rename = "type")]
    pub r#type: String,
    pub value: String,
    pub ttl: i64,
}

/// redis_execute_command 返回值（前端契约：result/type）。
#[derive(Serialize)]
pub struct CommandResult {
    pub result: String,
    #[serde(rename = "type")]
    pub r#type: String,
}

/// redis_zset_get 单个成员（前端契约：member/score，而非元组数组）。
#[derive(Serialize)]
pub struct ZsetItem {
    pub member: String,
    pub score: f64,
}

// 以下 Request 结构体保留作契约文档；命令本身用平铺参数，故未直接构造。
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct ConnectRequest { pub config: RedisConfig }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct DisconnectRequest { pub connection_id: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct ScanKeysRequest { pub connection_id: String, pub pattern: String, pub count: u32 }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct DeleteKeysRequest { pub connection_id: String, pub keys: Vec<String> }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct GetStringRequest { pub connection_id: String, pub key: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct SetStringRequest { pub connection_id: String, pub key: String, pub value: String, pub ttl: Option<i64> }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct GetHashRequest { pub connection_id: String, pub key: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct SetHashRequest { pub connection_id: String, pub key: String, pub field: String, pub value: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct DeleteHashFieldRequest { pub connection_id: String, pub key: String, pub field: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct GetListRequest { pub connection_id: String, pub key: String, pub start: i64, pub stop: i64 }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct PushListRequest { pub connection_id: String, pub key: String, pub value: String, pub direction: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct SetListItemRequest { pub connection_id: String, pub key: String, pub index: i64, pub value: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct PopListRequest { pub connection_id: String, pub key: String, pub direction: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct GetSetRequest { pub connection_id: String, pub key: String }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct AddSetRequest { pub connection_id: String, pub key: String, pub members: Vec<String> }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct RemoveSetRequest { pub connection_id: String, pub key: String, pub members: Vec<String> }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct GetZsetRequest { pub connection_id: String, pub key: String, pub start: i64, pub stop: i64 }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct AddZsetRequest { pub connection_id: String, pub key: String, pub member: String, pub score: f64 }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct RemoveZsetRequest { pub connection_id: String, pub key: String, pub members: Vec<String> }
#[allow(dead_code)]
#[derive(Deserialize)]
pub struct ExecuteCommandRequest { pub connection_id: String, pub command: String, pub args: Vec<String> }

#[tauri::command]
pub async fn redis_test_connection(config: RedisConfig) -> Result<ApiResponse<String>, String> {
    match RedisConnection::new(config).await {
        Ok(conn) => match conn.ping().await {
            Ok(result) => success(result),
            Err(e) => error(e.to_string()),
        },
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_connect(
    pool: State<'_, ConnectionPool>,
    config: RedisConfig,
) -> Result<ApiResponse<String>, String> {
    let id = config.id.clone();
    match RedisConnection::new(config).await {
        Ok(conn) => {
            pool.redis.write().await.insert(id.clone(), conn);
            success(id)
        }
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_disconnect(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
) -> Result<ApiResponse<()>, String> {
    pool.redis.write().await.remove(&connection_id);
    success(())
}

#[tauri::command]
pub async fn redis_get_server_info(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
) -> Result<ApiResponse<String>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.info().await {
        Ok(info) => success(info),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_scan_keys(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    pattern: String,
    count: u32,
    cursor: Option<u64>,
) -> Result<ApiResponse<ScanKeysResult>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    let start_cursor = cursor.unwrap_or(0);
    let (next_cursor, scanned) = match conn.scan_keys_with_meta(start_cursor, &pattern, count).await {
        Ok(v) => v,
        Err(e) => return error(e.to_string()),
    };
    let keys = scanned
        .into_iter()
        .map(|(key, r#type, ttl)| KeyInfo { key, r#type, ttl })
        .collect();
    success(ScanKeysResult { keys, cursor: next_cursor })
}

#[tauri::command]
pub async fn redis_delete_keys(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    keys: Vec<String>,
) -> Result<ApiResponse<u64>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.del(&keys).await {
        Ok(count) => success(count),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_get_value(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
) -> Result<ApiResponse<KeyValueResult>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    let r#type = conn.get_type(&key).await.unwrap_or_else(|_| "none".to_string());
    let ttl = conn.get_ttl(&key).await.unwrap_or(-1);
    // 仅 string 类型可直接取值；其他类型由各自的专用命令读取，这里返回空串避免报错。
    let value = if r#type == "string" {
        conn.get_string(&key).await.unwrap_or_default()
    } else {
        String::new()
    };
    success(KeyValueResult { r#type, value, ttl })
}

#[tauri::command]
pub async fn redis_set_value(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    value: String,
    ttl: Option<i64>,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.set_string(&key, &value, ttl).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_hash_get(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
) -> Result<ApiResponse<std::collections::HashMap<String, String>>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.hgetall(&key).await {
        Ok(data) => success(data),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_hash_set(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    field: String,
    value: String,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.hset(&key, &field, &value).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_hash_delete(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    fields: Vec<String>,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.hdel(&key, &fields).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_list_get(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    start: i64,
    stop: i64,
) -> Result<ApiResponse<Vec<String>>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.lrange(&key, start, stop).await {
        Ok(data) => success(data),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_list_push(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    values: Vec<String>,
    direction: String,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    for value in &values {
        let result = if direction == "left" {
            conn.lpush(&key, value).await
        } else {
            conn.rpush(&key, value).await
        };
        if let Err(e) = result {
            return error(e.to_string());
        }
    }
    success(())
}

#[tauri::command]
pub async fn redis_set_list_item(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    index: i64,
    value: String,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.lset(&key, index, &value).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_list_pop(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    direction: String,
) -> Result<ApiResponse<Option<String>>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    let result = if direction == "left" {
        conn.lpop(&key).await
    } else {
        conn.rpop(&key).await
    };
    match result {
        Ok(data) => success(data),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_set_get(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
) -> Result<ApiResponse<Vec<String>>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.smembers(&key).await {
        Ok(data) => success(data),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_set_add(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    members: Vec<String>,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.sadd(&key, &members).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_set_remove(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    members: Vec<String>,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.srem(&key, &members).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_zset_get(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    start: i64,
    stop: i64,
) -> Result<ApiResponse<Vec<ZsetItem>>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.zrange(&key, start, stop).await {
        Ok(data) => {
            let items = data.into_iter().map(|(member, score)| ZsetItem { member, score }).collect();
            success(items)
        }
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_zset_add(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    member: String,
    score: f64,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.zadd(&key, &member, score).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_zset_remove(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    key: String,
    members: Vec<String>,
) -> Result<ApiResponse<()>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    match conn.zrem(&key, &members).await {
        Ok(_) => success(()),
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn redis_execute_command(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    command: String,
    args: Option<Vec<String>>,
) -> Result<ApiResponse<CommandResult>, String> {
    let conn = match get_conn(&pool, &connection_id).await {
        Ok(c) => c,
        Err(e) => return error(e),
    };
    // 前端传整条命令行（如 "SET k v"），这里拆成 cmd + args；
    // 若调用方显式传了 args 则直接使用。
    let (cmd, parsed_args) = match args {
        Some(a) if !a.is_empty() => (command, a),
        _ => parse_command_line(&command),
    };
    if cmd.is_empty() {
        return error("Empty command".to_string());
    }
    match conn.execute_raw(&cmd, &parsed_args).await {
        Ok((r#type, result)) => success(CommandResult { result, r#type }),
        Err(e) => error(e.to_string()),
    }
}
