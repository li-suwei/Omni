use rumqttc::{self, AsyncClient, MqttOptions, QoS, Event, Packet, ConnectReturnCode, LastWill};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::{mpsc, oneshot};
use std::time::Duration;

#[derive(Error, Debug)]
pub enum MqttError {
    #[error("{0}")]
    ConnectionError(String),
    #[error("Publish failed: {0}")]
    PublishError(String),
    #[error("Subscribe failed: {0}")]
    SubscribeError(String),
    #[error("Connection not found: {0}")]
    NotFound(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MqttConfig {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub protocol: String, // "mqtt", "mqtts", "ws", "wss"
    pub client_id: String,
    pub username: Option<String>,
    pub password: Option<String>,
    pub clean_session: bool,
    pub keep_alive: u16,
    pub ssl: bool,
    #[serde(default)]
    pub will: Option<WillConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WillConfig {
    pub topic: String,
    pub payload: String,
    pub qos: u8,
    pub retain: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MqttMessage {
    pub topic: String,
    pub payload: String,
    pub qos: u8,
    pub retain: bool,
}

pub struct MqttConnection {
    pub client: AsyncClient,
    pub config: MqttConfig,
    pub event_tx: mpsc::UnboundedSender<MqttEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum MqttEvent {
    Connected { connection_id: String },
    Disconnected { connection_id: String, reason: String },
    Message { connection_id: String, topic: String, payload: String, qos: u8, retain: bool },
    Subscribed { connection_id: String, topic: String },
    Unsubscribed { connection_id: String, topic: String },
    Error { connection_id: String, message: String },
}

impl MqttConnection {
    pub async fn new(config: MqttConfig) -> Result<(Self, mpsc::UnboundedReceiver<MqttEvent>), MqttError> {
        let mut mqtt_options = MqttOptions::new(
            &config.client_id,
            &config.host,
            config.port,
        );

        mqtt_options.set_clean_session(config.clean_session);
        mqtt_options.set_keep_alive(Duration::from_secs(config.keep_alive as u64));

        if let (Some(user), Some(pass)) = (&config.username, &config.password) {
            mqtt_options.set_credentials(user, pass);
        }

        if let Some(will) = &config.will {
            if !will.topic.is_empty() {
                let qos = match will.qos {
                    1 => QoS::AtLeastOnce,
                    2 => QoS::ExactlyOnce,
                    _ => QoS::AtMostOnce,
                };
                mqtt_options.set_last_will(LastWill::new(
                    will.topic.clone(),
                    will.payload.clone().into_bytes(),
                    qos,
                    will.retain,
                ));
            }
        }

        let (client, mut eventloop) = AsyncClient::new(mqtt_options, 10);
        let (event_tx, event_rx) = mpsc::unbounded_channel();
        // (是否成功, 失败原因) —— 把真实原因带回调用方，避免前端只看到「连接被代理拒绝或失败」
        let (init_tx, init_rx) = oneshot::channel::<(bool, String)>();

        let connection_id = config.id.clone();
        let tx_clone = event_tx.clone();

        // Spawn event loop handler
        tokio::spawn(async move {
            let mut init_tx = Some(init_tx);
            loop {
                match eventloop.poll().await {
                    Ok(Event::Incoming(Packet::ConnAck(ack))) => {
                        match ack.code {
                            ConnectReturnCode::Success => {
                                let _ = tx_clone.send(MqttEvent::Connected {
                                    connection_id: connection_id.clone(),
                                });
                                if let Some(tx) = init_tx.take() { let _ = tx.send((true, String::new())); }
                            }
                            other => {
                                let reason = match other {
                                    ConnectReturnCode::RefusedProtocolVersion => "broker 拒绝：MQTT 协议版本不匹配".to_string(),
                                    ConnectReturnCode::BadClientId => "broker 拒绝：ClientID 非法或已被占用".to_string(),
                                    ConnectReturnCode::ServiceUnavailable => "broker 拒绝：服务不可用（可能未授权该 listener 或过载）".to_string(),
                                    ConnectReturnCode::BadUserNamePassword => "broker 拒绝：用户名或密码错误".to_string(),
                                    ConnectReturnCode::NotAuthorized => "broker 拒绝：未授权（ACL/匿名策略）".to_string(),
                                    _ => format!("broker 拒绝：{:?}", other),
                                };
                                let _ = tx_clone.send(MqttEvent::Error {
                                    connection_id: connection_id.clone(),
                                    message: reason.clone(),
                                });
                                if let Some(tx) = init_tx.take() { let _ = tx.send((false, reason)); }
                                break;
                            }
                        }
                    }
                    Ok(Event::Incoming(Packet::Publish(publish))) => {
                        let payload = String::from_utf8_lossy(&publish.payload).to_string();
                        let _ = tx_clone.send(MqttEvent::Message {
                            connection_id: connection_id.clone(),
                            topic: publish.topic.clone(),
                            payload,
                            qos: publish.qos as u8,
                            retain: publish.retain,
                        });
                    }
                    Ok(Event::Incoming(Packet::SubAck(_))) => {
                        // Subscription acknowledged
                    }
                    Ok(Event::Incoming(Packet::UnsubAck(_))) => {
                        // Unsubscription acknowledged
                    }
                    Ok(Event::Incoming(_)) => {}
                    Ok(Event::Outgoing(_)) => {}
                    Err(e) => {
                        let reason = format!("连接错误：{}", e);
                        let _ = tx_clone.send(MqttEvent::Disconnected {
                            connection_id: connection_id.clone(),
                            reason: reason.clone(),
                        });
                        if let Some(tx) = init_tx.take() { let _ = tx.send((false, reason)); }
                        break;
                    }
                }
            }
        });

        // 等待首个 ConnAck：成功才返回 Ok，拒绝/出错/超时均返回 Err（避免「闪一下已连接后断开」）
        match tokio::time::timeout(Duration::from_secs(10), init_rx).await {
            Ok(Ok((true, _))) => Ok((Self { client, config, event_tx }, event_rx)),
            Ok(Ok((false, reason))) => Err(MqttError::ConnectionError(reason)),
            Ok(Err(_)) => Err(MqttError::ConnectionError("连接事件循环已结束".into())),
            Err(_) => Err(MqttError::ConnectionError(
                "连接超时：10 秒内未收到 broker 的 CONNACK（可能 host/port 不通、防火墙拦截、或协议/端口不匹配）".into(),
            )),
        }
    }

    pub async fn subscribe(&self, topic: &str, qos: u8) -> Result<(), MqttError> {
        let qos = match qos {
            0 => QoS::AtMostOnce,
            1 => QoS::AtLeastOnce,
            2 => QoS::ExactlyOnce,
            _ => QoS::AtMostOnce,
        };
        self.client.subscribe(topic, qos)
            .await
            .map_err(|e| MqttError::SubscribeError(e.to_string()))?;
        
        let _ = self.event_tx.send(MqttEvent::Subscribed {
            connection_id: self.config.id.clone(),
            topic: topic.to_string(),
        });
        
        Ok(())
    }

    pub async fn unsubscribe(&self, topic: &str) -> Result<(), MqttError> {
        self.client.unsubscribe(topic)
            .await
            .map_err(|e| MqttError::SubscribeError(e.to_string()))?;
        
        let _ = self.event_tx.send(MqttEvent::Unsubscribed {
            connection_id: self.config.id.clone(),
            topic: topic.to_string(),
        });
        
        Ok(())
    }

    pub async fn publish(&self, topic: &str, payload: &str, qos: u8, retain: bool) -> Result<(), MqttError> {
        let qos = match qos {
            0 => QoS::AtMostOnce,
            1 => QoS::AtLeastOnce,
            2 => QoS::ExactlyOnce,
            _ => QoS::AtMostOnce,
        };
        self.client.publish(topic, qos, retain, payload)
            .await
            .map_err(|e| MqttError::PublishError(e.to_string()))?;
        Ok(())
    }

    pub async fn disconnect(&self) -> Result<(), MqttError> {
        self.client.disconnect()
            .await
            .map_err(|e| MqttError::ConnectionError(e.to_string()))?;
        Ok(())
    }
}
