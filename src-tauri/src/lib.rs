use tauri::Manager;

mod commands;
mod services;

use commands::{redis as redis_cmds, mqtt as mqtt_cmds, kafka as kafka_cmds, stream as stream_cmds};
use services::connection_pool::ConnectionPool;
use services::stream_proxy;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Initialize connection pool
            let pool = ConnectionPool::new();
            app.manage(pool);

            // 启动 RTMP->FLV 代理服务（仅绑定 127.0.0.1），状态句柄交给 Tauri 管理。
            let proxy_handle =
                tauri::async_runtime::block_on(stream_proxy::start());
            app.manage(proxy_handle);

            log::info!("Omni started successfully");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Redis commands
            redis_cmds::redis_test_connection,
            redis_cmds::redis_connect,
            redis_cmds::redis_disconnect,
            redis_cmds::redis_get_server_info,
            redis_cmds::redis_scan_keys,
            redis_cmds::redis_delete_keys,
            redis_cmds::redis_get_value,
            redis_cmds::redis_set_value,
            redis_cmds::redis_hash_get,
            redis_cmds::redis_hash_set,
            redis_cmds::redis_hash_delete,
            redis_cmds::redis_list_get,
            redis_cmds::redis_list_push,
            redis_cmds::redis_set_list_item,
            redis_cmds::redis_list_pop,
            redis_cmds::redis_set_get,
            redis_cmds::redis_set_add,
            redis_cmds::redis_set_remove,
            redis_cmds::redis_zset_get,
            redis_cmds::redis_zset_add,
            redis_cmds::redis_zset_remove,
            redis_cmds::redis_execute_command,
            // MQTT commands
            mqtt_cmds::mqtt_test_connection,
            mqtt_cmds::mqtt_connect,
            mqtt_cmds::mqtt_disconnect,
            mqtt_cmds::mqtt_subscribe,
            mqtt_cmds::mqtt_unsubscribe,
            mqtt_cmds::mqtt_publish,
            // Kafka commands
            kafka_cmds::kafka_test_connection,
            kafka_cmds::kafka_connect,
            kafka_cmds::kafka_disconnect,
            kafka_cmds::kafka_list_topics,
            kafka_cmds::kafka_create_topic,
            kafka_cmds::kafka_delete_topic,
            kafka_cmds::kafka_get_topic_detail,
            kafka_cmds::kafka_fetch_messages,
            kafka_cmds::kafka_fetch_messages_stream,
            kafka_cmds::kafka_fetch_one,
            kafka_cmds::kafka_produce_message,
            // Stream proxy (RTMP -> FLV)
            stream_cmds::stream_proxy_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
