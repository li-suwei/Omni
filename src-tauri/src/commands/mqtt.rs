use tauri::{AppHandle, Emitter, State};
use serde::{Deserialize, Serialize};
use crate::services::connection_pool::ConnectionPool;
use crate::services::mqtt::{MqttConfig, MqttConnection};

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
pub struct ConnectRequest {
    pub config: MqttConfig,
}

#[derive(Deserialize)]
pub struct SubscribeRequest {
    pub connection_id: String,
    pub topic: String,
    pub qos: u8,
}

#[derive(Deserialize)]
pub struct UnsubscribeRequest {
    pub connection_id: String,
    pub topic: String,
}

#[derive(Deserialize)]
pub struct PublishRequest {
    pub connection_id: String,
    pub topic: String,
    pub payload: String,
    pub qos: u8,
    pub retain: bool,
}

#[tauri::command]
pub async fn mqtt_test_connection(config: MqttConfig) -> Result<ApiResponse<String>, String> {
    match MqttConnection::new(config).await {
        Ok((conn, _rx)) => {
            let _ = conn.disconnect().await;
            success("Connection successful".to_string())
        }
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn mqtt_connect(
    app: AppHandle,
    pool: State<'_, ConnectionPool>,
    config: MqttConfig,
) -> Result<ApiResponse<String>, String> {
    let id = config.id.clone();
    match MqttConnection::new(config).await {
        Ok((conn, mut event_rx)) => {
            // 转发后端 MQTT 事件到前端（Tauri event），替代旧 SSE 通路
            let app_clone = app.clone();
            tokio::spawn(async move {
                while let Some(ev) = event_rx.recv().await {
                    let _ = app_clone.emit("mqtt_event", &ev);
                }
            });
            let mut pool = pool.mqtt.write().await;
            // 重连同一 id 时先停掉旧连接的事件循环，避免双事件循环互踢导致闪断
            if let Some(old) = pool.remove(&id) {
                let _ = old.disconnect().await;
            }
            pool.insert(id.clone(), conn);
            success(id)
        }
        Err(e) => error(e.to_string()),
    }
}

#[tauri::command]
pub async fn mqtt_disconnect(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
) -> Result<ApiResponse<()>, String> {
    let mut pool = pool.mqtt.write().await;
    if let Some(conn) = pool.remove(&connection_id) {
        let _ = conn.disconnect().await;
    }
    success(())
}

#[tauri::command]
pub async fn mqtt_subscribe(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic: String,
    qos: u8,
) -> Result<ApiResponse<()>, String> {
    let pool = pool.mqtt.read().await;
    match pool.get(&connection_id) {
        Some(conn) => match conn.subscribe(&topic, qos).await {
            Ok(_) => success(()),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn mqtt_unsubscribe(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic: String,
) -> Result<ApiResponse<()>, String> {
    let pool = pool.mqtt.read().await;
    match pool.get(&connection_id) {
        Some(conn) => match conn.unsubscribe(&topic).await {
            Ok(_) => success(()),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}

#[tauri::command]
pub async fn mqtt_publish(
    pool: State<'_, ConnectionPool>,
    connection_id: String,
    topic: String,
    payload: String,
    qos: u8,
    retain: bool,
) -> Result<ApiResponse<()>, String> {
    let pool = pool.mqtt.read().await;
    match pool.get(&connection_id) {
        Some(conn) => match conn.publish(&topic, &payload, qos, retain).await {
            Ok(_) => success(()),
            Err(e) => error(e.to_string()),
        },
        None => error("Connection not found".to_string()),
    }
}
