/**
 * 应用启动初始化占位。
 *
 * 历史上这里会 await initStorage() 再渲染子树，以保证 MqttContext 等使用
 * 同步缓存 API 的模块能拿到已加载的数据。现已将同步读改为各 Provider 内部
 * 的异步回填（见 MqttContext），且 main.tsx 在渲染前就并行触发 initStorage()，
 * 因此不再需要在这里阻塞首屏。保留组件仅作向后兼容的占位。
 */
export default function AppInitializer({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
