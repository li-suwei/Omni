use tauri::State;

use crate::services::stream_proxy::{StreamProxyHandle, StreamProxyStatus};

/// 查询 RTMP 代理服务状态：是否可用 + 代理 base_url。
#[tauri::command]
pub fn stream_proxy_status(
    state: State<'_, StreamProxyHandle>,
) -> StreamProxyStatus {
    state.status()
}
