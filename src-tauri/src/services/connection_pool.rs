use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

use crate::services::redis::RedisConnection;
use crate::services::mqtt::MqttConnection;
use crate::services::kafka::KafkaConnection;

/// Global connection pool managing all protocol connections
pub struct ConnectionPool {
    pub redis: Arc<RwLock<HashMap<String, RedisConnection>>>,
    pub mqtt: Arc<RwLock<HashMap<String, MqttConnection>>>,
    pub kafka: Arc<RwLock<HashMap<String, Arc<KafkaConnection>>>>,
}

impl ConnectionPool {
    pub fn new() -> Self {
        Self {
            redis: Arc::new(RwLock::new(HashMap::new())),
            mqtt: Arc::new(RwLock::new(HashMap::new())),
            kafka: Arc::new(RwLock::new(HashMap::new())),
        }
    }
}

impl Clone for ConnectionPool {
    fn clone(&self) -> Self {
        Self {
            redis: Arc::clone(&self.redis),
            mqtt: Arc::clone(&self.mqtt),
            kafka: Arc::clone(&self.kafka),
        }
    }
}
