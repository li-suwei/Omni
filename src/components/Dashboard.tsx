import { useState, useEffect } from 'react';
import { useConnection } from '@/contexts/ConnectionContext';
import { redisApi } from '@/lib/ipc';

interface ServerInfo {
  info: Record<string, string>;
}

export function Dashboard() {
  const { currentConnection } = useConnection();
  const [data, setData] = useState<ServerInfo | null>(null);
  const [dbSize, setDbSize] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentConnection) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    const loadData = async () => {
      try {
        // 连接已由 RedisTool 在选中连接时建立，这里只读取服务器信息
        // INFO 不含 key 总数，需单独跑 DBSIZE
        const [result, sizeRes] = await Promise.all([
          redisApi.getServerInfo(currentConnection.id),
          redisApi.executeCommand(currentConnection.id, 'DBSIZE'),
        ]);
        if (!cancelled) {
          if (result.success && typeof result.data === 'string') {
            setData({ info: parseInfo(result.data) });
          } else {
            setError(result.message || '获取服务器信息失败');
          }
          if (sizeRes.success && sizeRes.data) {
            setDbSize(parseInt(sizeRes.data.result, 10));
          } else {
            setDbSize(null);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [currentConnection]);

  if (loading) {
    return <LoadingSkeleton />;
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-red-500/10 flex items-center justify-center">
            <svg className="w-8 h-8 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-foreground mb-2">连接失败</h3>
          <p className="text-muted-foreground text-sm max-w-xs">{error}</p>
          <p className="text-muted-foreground/60 text-xs mt-4">请在左侧编辑连接配置</p>
        </div>
      </div>
    );
  }

  const info = data?.info || {};

  const statsCards = [
    { label: 'Key 总数', value: dbSize != null ? String(dbSize) : '-', icon: '📦', color: 'from-cyan-500/20 to-blue-500/20' },
    {
      label: '已连接客户端',
      value: info['connected_clients'] || '0',
      icon: '👥',
      color: 'from-emerald-500/20 to-teal-500/20',
    },
    {
      label: '已用内存',
      value: formatMemory(info['used_memory_human']),
      icon: '💾',
      color: 'from-purple-500/20 to-pink-500/20',
    },
    {
      label: '累计命令',
      value: formatNumber(info['total_commands_processed']),
      icon: '⚡',
      color: 'from-amber-500/20 to-orange-500/20',
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-6 no-scrollbar">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">{currentConnection?.name}</h1>
        <p className="text-muted-foreground text-sm mt-1 font-mono">
          {currentConnection?.host}:{currentConnection?.port}/db{currentConnection?.dbIndex ?? 0}
        </p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4 mb-6">
        {statsCards.map((card) => (
          <div
            key={card.label}
            className={`bg-gradient-to-br ${card.color} rounded-xl border border-border/50 p-5`}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-muted-foreground text-sm">{card.label}</p>
                <p className="text-2xl font-bold text-foreground mt-2">{card.value}</p>
              </div>
              <span className="text-2xl">{card.icon}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Info Sections */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-6">
        {/* Server Info */}
        <InfoCard title="服务器信息" icon="🖥️">
          <InfoRow label="Redis 版本" value={info['redis_version']} />
          <InfoRow label="模式" value={info['redis_mode']} />
          <InfoRow label="操作系统" value={info['os']} />
          <InfoRow label="进程 ID" value={info['process_id']} />
          <InfoRow label="已运行天数" value={`${info['uptime_in_days']} 天`} />
          <InfoRow label="TCP 端口" value={info['tcp_port']} />
        </InfoCard>

        {/* Memory Info */}
        <InfoCard title="内存信息" icon="💾">
          <InfoRow label="已用内存" value={info['used_memory_human']} />
          <InfoRow label="峰值内存" value={info['used_memory_peak_human']} />
          <InfoRow label="内存分配器" value={info['mem_allocator']} />
          <InfoRow label="内存碎片化率" value={info['mem_fragmentation_ratio']} />
          <InfoRow label="最大内存" value={info['maxmemory_human'] || '未设置'} />
          <InfoRow label="淘汰策略" value={info['maxmemory_policy']} />
        </InfoCard>

        {/* Stats */}
        <InfoCard title="性能统计" icon="📊">
          <InfoRow label="总连接数" value={info['total_connections_received']} />
          <InfoRow label="总命令数" value={info['total_commands_processed']} />
          <InfoRow label="瞬时 QPS" value={info['instantaneous_ops_per_sec']} />
          <InfoRow label="键命中数" value={info['keyspace_hits']} />
          <InfoRow label="键未命中数" value={info['keyspace_misses']} />
          <InfoRow label="命中率" value={calculateHitRate(info['keyspace_hits'], info['keyspace_misses'])} />
        </InfoCard>

        {/* Persistence */}
        <InfoCard title="持久化" icon="🔒">
          <InfoRow label="RDB 状态" value={info['rdb_last_bgsave_status']} />
          <InfoRow label="RDB 最后保存时间" value={formatTimestamp(info['rdb_last_save_time'])} />
          <InfoRow label="RDB 文件大小" value={formatBytes(info['rdb_last_cow_size'])} />
          <InfoRow label="AOF 状态" value={info['aof_enabled'] === '1' ? '开启' : '关闭'} />
          {info['aof_enabled'] === '1' && (
            <>
              <InfoRow label="AOF 重写大小" value={formatBytes(info['aof_current_size'])} />
              <InfoRow label="AOF 缓冲区大小" value={formatBytes(info['aof_buffer_length'])} />
            </>
          )}
        </InfoCard>
      </div>
    </div>
  );
}

// 解析 Redis INFO 命令的原始文本为 key->value 字典
// 形如：
//   # Server
//   redis_version:7.0.0
//   ...
function parseInfo(raw: string): Record<string, string> {
  const info: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    info[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return info;
}

function InfoCard({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <div className="bg-card/50 rounded-xl border border-border/50 overflow-hidden">
      <div className="px-5 py-3 border-b border-border/50 flex items-center gap-2">
        <span>{icon}</span>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      </div>
      <div className="p-5 divide-y divide-border/50">{children}</div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm text-foreground font-mono">{value || '-'}</span>
    </div>
  );
}

function formatMemory(value?: string) {
  if (!value) return '-';
  return value.toUpperCase();
}

function formatNumber(value?: string) {
  if (!value) return '-';
  const num = parseInt(value, 10);
  if (isNaN(num)) return value;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
}

function formatBytes(value?: string) {
  if (!value || value === '0') return '-';
  const num = parseInt(value, 10);
  if (isNaN(num)) return value;
  if (num >= 1073741824) return (num / 1073741824).toFixed(2) + ' GB';
  if (num >= 1048576) return (num / 1048576).toFixed(2) + ' MB';
  if (num >= 1024) return (num / 1024).toFixed(2) + ' KB';
  return num + ' B';
}

function formatTimestamp(value?: string) {
  if (!value) return '-';
  const timestamp = parseInt(value, 10);
  if (isNaN(timestamp)) return value;
  const date = new Date(timestamp * 1000);
  return date.toLocaleString('zh-CN');
}

function calculateHitRate(hits?: string, misses?: string) {
  const h = parseInt(hits || '0', 10);
  const m = parseInt(misses || '0', 10);
  const total = h + m;
  if (total === 0) return '-';
  return ((h / total) * 100).toFixed(2) + '%';
}

function LoadingSkeleton() {
  return (
    <div className="h-full overflow-y-auto p-6 no-scrollbar">
      <div className="mb-6">
        <div className="h-8 w-48 bg-muted rounded animate-pulse mb-2" />
        <div className="h-4 w-64 bg-muted rounded animate-pulse" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4 mb-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-card/50 rounded-xl border border-border/50 p-5">
            <div className="h-4 w-20 bg-accent/50 rounded animate-pulse mb-3" />
            <div className="h-8 w-24 bg-accent/50 rounded animate-pulse" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-card/50 rounded-xl border border-border/50 overflow-hidden">
            <div className="px-5 py-3 border-b border-border/50">
              <div className="h-4 w-24 bg-accent/50 rounded animate-pulse" />
            </div>
            <div className="p-5 space-y-3">
              {[1, 2, 3, 4].map((j) => (
                <div key={j} className="flex items-center justify-between">
                  <div className="h-4 w-24 bg-accent/50 rounded animate-pulse" />
                  <div className="h-4 w-20 bg-accent/50 rounded animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
