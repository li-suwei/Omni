use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum RedisError {
    #[error("Connection failed: {0}")]
    ConnectionError(String),
    #[error("Command failed: {0}")]
    CommandError(String),
    #[error("Connection not found: {0}")]
    NotFound(String),
}

#[derive(Clone)]
pub struct RedisConnection {
    pub client: redis::Client,
    pub connection_manager: redis::aio::ConnectionManager,
    pub config: RedisConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RedisConfig {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
    pub db: i32,
    pub ssl: bool,
}

impl RedisConnection {
    pub async fn new(config: RedisConfig) -> Result<Self, RedisError> {
        let url = build_redis_url(&config);
        let client = redis::Client::open(url)
            .map_err(|e| RedisError::ConnectionError(e.to_string()))?;

        let connection_manager = redis::aio::ConnectionManager::new(client.clone())
            .await
            .map_err(|e| RedisError::ConnectionError(e.to_string()))?;

        Ok(Self {
            client,
            connection_manager,
            config,
        })
    }

    pub async fn ping(&self) -> Result<String, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: String = redis::cmd("PING")
            .query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn info(&self) -> Result<String, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: String = redis::cmd("INFO")
            .query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn scan(&self, pattern: &str, count: u32) -> Result<Vec<String>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let mut keys = Vec::new();
        let mut cursor: u64 = 0;

        loop {
            let (next_cursor, scanned): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(cursor)
                .arg("MATCH")
                .arg(pattern)
                .arg("COUNT")
                .arg(count)
                .query_async(&mut conn)
                .await
                .map_err(|e| RedisError::CommandError(e.to_string()))?;

            keys.extend(scanned);
            cursor = next_cursor;
            if cursor == 0 {
                break;
            }
        }

        Ok(keys)
    }

    /// 单次 SCAN：返回 (next_cursor, 本批 keys)，由调用方决定是否继续翻页。
    pub async fn scan_page(&self, cursor: u64, pattern: &str, count: u32) -> Result<(u64, Vec<String>), RedisError> {
        let mut conn = self.connection_manager.clone();
        let (next_cursor, scanned): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(pattern)
            .arg("COUNT")
            .arg(count)
            .query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok((next_cursor, scanned))
    }

    /// 单次 SCAN 并用 pipeline 一次性取回每个 key 的 TYPE 与 TTL。
    /// 关键性能优化：把 1 + 2N 次往返压成 2 次（SCAN 一次 + TYPE/TTL pipeline 一次），
    /// 否则每批 500 key 在远程 Redis 上要 1001 次往返、几十秒。
    /// 返回 (next_cursor, Vec<(key, type, ttl)>)。
    pub async fn scan_keys_with_meta(
        &self,
        cursor: u64,
        pattern: &str,
        count: u32,
    ) -> Result<(u64, Vec<(String, String, i64)>), RedisError> {
        let mut conn = self.connection_manager.clone();
        let (next_cursor, scanned): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(pattern)
            .arg("COUNT")
            .arg(count)
            .query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;

        if scanned.is_empty() {
            return Ok((next_cursor, Vec::new()));
        }

        // pipeline：对每个 key 依次排队 TYPE、TTL，一次往返全部取回。
        let mut pipe = redis::pipe();
        for k in &scanned {
            pipe.cmd("TYPE").arg(k);
            pipe.cmd("TTL").arg(k);
        }
        let results: Vec<redis::Value> = pipe
            .query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;

        let mut out = Vec::with_capacity(scanned.len());
        for (i, k) in scanned.iter().enumerate() {
            let t = match results.get(i * 2) {
                Some(redis::Value::SimpleString(s)) => s.clone(),
                Some(redis::Value::BulkString(b)) => String::from_utf8_lossy(b).to_string(),
                _ => "none".to_string(),
            };
            let ttl = match results.get(i * 2 + 1) {
                Some(redis::Value::Int(n)) => *n,
                _ => -1,
            };
            out.push((k.clone(), t, ttl));
        }
        Ok((next_cursor, out))
    }

    /// 返回 key 的数据类型（string/list/hash/set/zset/stream/none）。
    /// 注意：必须用 TYPE 命令，不能用 OBJECT ENCODING（后者返回 embstr/ziplist 等内部编码）。
    pub async fn get_type(&self, key: &str) -> Result<String, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: String = redis::cmd("TYPE")
            .arg(key)
            .query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn get_ttl(&self, key: &str) -> Result<i64, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: i64 = conn.ttl(key)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn get_string(&self, key: &str) -> Result<String, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: String = conn.get(key)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn set_string(&self, key: &str, value: &str, ttl: Option<i64>) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        if let Some(ttl) = ttl {
            let _: () = conn.set_ex(key, value, ttl as u64)
                .await
                .map_err(|e| RedisError::CommandError(e.to_string()))?;
        } else {
            let _: () = conn.set(key, value)
                .await
                .map_err(|e| RedisError::CommandError(e.to_string()))?;
        }
        Ok(())
    }

    pub async fn del(&self, keys: &[String]) -> Result<u64, RedisError> {
        let mut conn = self.connection_manager.clone();
        let keys_slice: Vec<&str> = keys.iter().map(|s| s.as_str()).collect();
        let result: u64 = conn.del(keys_slice)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn hgetall(&self, key: &str) -> Result<HashMap<String, String>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: HashMap<String, String> = conn.hgetall(key)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn hset(&self, key: &str, field: &str, value: &str) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.hset(key, field, value)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn hdel(&self, key: &str, fields: &[String]) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let fields_slice: Vec<&str> = fields.iter().map(|s| s.as_str()).collect();
        let _: () = conn.hdel(key, fields_slice)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn lrange(&self, key: &str, start: i64, stop: i64) -> Result<Vec<String>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: Vec<String> = conn.lrange(key, start as isize, stop as isize)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn lpush(&self, key: &str, value: &str) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.lpush(key, value)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn rpush(&self, key: &str, value: &str) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.rpush(key, value)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn lset(&self, key: &str, index: i64, value: &str) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.lset(key, index as isize, value)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn lpop(&self, key: &str) -> Result<Option<String>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: Option<String> = conn.lpop(key, None)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn rpop(&self, key: &str) -> Result<Option<String>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: Option<String> = conn.rpop(key, None)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn smembers(&self, key: &str) -> Result<Vec<String>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: Vec<String> = conn.smembers(key)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn sadd(&self, key: &str, members: &[String]) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.sadd(key, members)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn srem(&self, key: &str, members: &[String]) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.srem(key, members)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn zrange(&self, key: &str, start: i64, stop: i64) -> Result<Vec<(String, f64)>, RedisError> {
        let mut conn = self.connection_manager.clone();
        let result: Vec<(String, f64)> = conn.zrange_withscores(key, start as isize, stop as isize)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(result)
    }

    pub async fn zadd(&self, key: &str, member: &str, score: f64) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.zadd(key, member, score)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    pub async fn zrem(&self, key: &str, members: &[String]) -> Result<(), RedisError> {
        let mut conn = self.connection_manager.clone();
        let _: () = conn.zrem(key, members)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(())
    }

    /// 执行任意 Redis 命令，返回 (reply_type, stringified_result)。
    /// 用 redis::Value 接收任意回复再格式化，避免 `query_async::<String>` 对
    /// integer/array/status 等回复报错（如 DBSIZE / KEYS / HGETALL）。
    pub async fn execute_raw(&self, cmd: &str, args: &[String]) -> Result<(String, String), RedisError> {
        let mut conn = self.connection_manager.clone();
        let mut redis_cmd = redis::cmd(cmd);
        for arg in args {
            redis_cmd.arg(arg);
        }
        let value: redis::Value = redis_cmd.query_async(&mut conn)
            .await
            .map_err(|e| RedisError::CommandError(e.to_string()))?;
        Ok(format_value(value))
    }
}

/// 把 redis::Value 递归格式化为 (type, text)，type 用于前端区分回复类型。
fn format_value(value: redis::Value) -> (String, String) {
    use redis::Value;
    match value {
        Value::Nil => ("nil".to_string(), "(nil)".to_string()),
        Value::Int(n) => ("integer".to_string(), n.to_string()),
        Value::BulkString(bytes) => {
            let s = String::from_utf8_lossy(&bytes).to_string();
            ("bulk".to_string(), s)
        }
        Value::Array(items) => {
            if items.is_empty() {
                return ("array".to_string(), "(empty array)".to_string());
            }
            let width = items.len().to_string().len();
            let mut out = String::new();
            for (i, item) in items.iter().enumerate() {
                let (_, text) = format_value(item.clone());
                if i > 0 {
                    out.push('\n');
                }
                out.push_str(&format!("{:>width$}) {}", i + 1, text, width = width));
            }
            ("array".to_string(), out)
        }
        Value::SimpleString(s) => ("status".to_string(), s),
        Value::Okay => ("status".to_string(), "OK".to_string()),
        Value::Double(n) => ("double".to_string(), n.to_string()),
        Value::Boolean(b) => ("boolean".to_string(), b.to_string()),
        Value::ServerError(e) => ("error".to_string(), format!("{:?}", e)),
        Value::Push { data, .. } => {
            let parts: Vec<String> = data.into_iter().map(|v| format_value(v).1).collect();
            ("push".to_string(), parts.join("\n"))
        }
        other => ("bulk".to_string(), format!("{:?}", other)),
    }
}

/// 解析一行 Redis 命令（支持双引号包裹含空格的参数），拆分为 (cmd, args)。
pub fn parse_command_line(line: &str) -> (String, Vec<String>) {
    let mut tokens: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut escape = false;
    for ch in line.chars() {
        if escape {
            current.push(ch);
            escape = false;
            continue;
        }
        match ch {
            '\\' if in_quotes => escape = true,
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            c => current.push(c),
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    match tokens.split_first() {
        Some((first, rest)) => (first.clone(), rest.to_vec()),
        None => (String::new(), Vec::new()),
    }
}

fn build_redis_url(config: &RedisConfig) -> String {
    let scheme = if config.ssl { "rediss" } else { "redis" };
    let auth = match (&config.username, &config.password) {
        (Some(user), Some(pass)) => format!("{}:{}@", user, pass),
        (None, Some(pass)) => format!(":{}@", pass),
        _ => String::new(),
    };
    format!("{}://{}{}:{}/{}", scheme, auth, config.host, config.port, config.db)
}
