import { useState, useEffect, useRef, useMemo } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import { useKafka, type KafkaConnectionConfig, type KafkaTopicInfo } from '@/contexts/KafkaContext';
import { kafkaApi } from '@/lib/ipc';
import { useSettings } from '@/contexts/SettingsContext';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { DateTimePicker } from '@/components/DateTimePicker';
import {
  Plus, RefreshCw, Search, Trash2, Edit, Power, PowerOff,
  X, Check, AlertCircle, Loader2,
  FileText, Send, Layers, ArrowUp, ArrowDown, ArrowUpDown,
  Repeat, Hash, ArrowUpToLine, Copy
} from 'lucide-react';

function generateId(): string {
  return `kafka_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

// 紧凑数字格式：1234 → 1.2K，1500000 → 1.5M
function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

// 复制文本到剪贴板（navigator.clipboard 不可用时回退 execCommand）
function copyToClipboard(text: string) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text);
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

// Topic 概览统计卡：左侧色条 + 图标 + 大数值 + 副标题
function TopicStatCard({ icon, label, value, sub, accent }: {
  icon: React.ReactNode; label: string; value: string; sub?: string; accent: string;
}) {
  return (
    <div className="relative overflow-hidden bg-card rounded-lg border border-border p-3.5 flex items-center gap-3">
      <div className="absolute left-0 top-0 bottom-0 w-[3px]" style={{ background: accent }} />
      <div className="w-9 h-9 rounded-[10px] grid place-items-center shrink-0" style={{ background: `${accent}26`, color: accent }}>
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[11px] text-muted-foreground/60 tracking-wide uppercase">{label}</div>
        <div className="text-xl font-bold leading-tight truncate">{value}</div>
        {sub && <div className="text-[11px] text-muted-foreground mt-0.5 truncate">{sub}</div>}
      </div>
    </div>
  );
}

export function KafkaTool() {
  return <KafkaToolInner />;
}

// Kafka 空状态欢迎页：对齐 Redis WelcomePage 结构，cyan 配色，含添加连接按钮
function KafkaWelcomePage({ onAddConnection }: { onAddConnection: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center max-w-lg px-8">
        <div className="mb-8 flex justify-center">
          <div className="relative">
            <div className="absolute inset-0 bg-cyan-500/20 blur-3xl rounded-full" />
            <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/30">
              <Layers className="w-10 h-10 text-foreground" />
            </div>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-foreground mb-3">Kafka 流数据管理</h1>
        <p className="text-muted-foreground mb-8 leading-relaxed">
          支持 Topic 管理、消息查询与发送、多格式预览等功能。
          <br />
          先添加一个 Kafka 连接开始使用吧。
        </p>
        <button
          onClick={onAddConnection}
          className="px-6 py-3 bg-gradient-to-r from-cyan-500 to-blue-600 text-foreground font-medium rounded-xl hover:shadow-lg hover:shadow-cyan-500/30 transition-all"
        >
          添加 Kafka 连接
        </button>
        <div className="mt-12 grid grid-cols-2 gap-4 text-left">
          <KafkaFeatureCard title="Topic 管理" desc="分区 / 副本 / 保留策略" />
          <KafkaFeatureCard title="消息查询" desc="Offset + 关键词过滤" />
          <KafkaFeatureCard title="消息发送" desc="Produce + Key 路由" />
          <KafkaFeatureCard title="多格式预览" desc="JSON / XML / Hex / Text" />
        </div>
      </div>
    </div>
  );
}

function KafkaFeatureCard({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="p-4 rounded-xl bg-card/50 border border-border/50">
      <div className="text-sm font-medium text-foreground mb-1">{title}</div>
      <div className="text-xs text-muted-foreground/60">{desc}</div>
    </div>
  );
}

function KafkaToolInner() {
  const { t } = useSettings();
  const {
    connections,
    activeConnectionId,
    isConnected,
    topics,
    topicsLoading,
    topicDetail,
    messages,
    messagesLoading,
    loadConnections,
    saveConnection,
    deleteConnection,
    connect,
    disconnect,
    fetchTopics,
    fetchTopicDetail,
    createTopic,
    deleteTopic,
    fetchMessages,
    produceMessage,
    clearMessages,
  } = useKafka();

  // UI 状态
  const [showConnectionDialog, setShowConnectionDialog] = useState(false);
  const [editingConnection, setEditingConnection] = useState<KafkaConnectionConfig | null>(null);
  const [showNewTopicDialog, setShowNewTopicDialog] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<KafkaTopicInfo | null>(null);
  const [showTopicDetail, setShowTopicDetail] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; connectionId: string } | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [expandedMessage, setExpandedMessage] = useState<number | null>(null);
  const [messageFormat, setMessageFormat] = useState<'text' | 'json' | 'hex' | 'xml'>('json');
  const [copied, setCopied] = useState(false);
  // C1：展开行时懒加载全文 value（列表只回传 512 字节预览）。key=`partition:offset`
  const [fullValueCache, setFullValueCache] = useState<Record<string, string>>({});
  const [loadingFull, setLoadingFull] = useState(false);
  // 消息列表客户端排序：sortKey=null 表示沿用查询返回的原始顺序，否则按字段升/降序
  const [sortKey, setSortKey] = useState<'offset' | 'time' | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<{ topicName: string } | null>(null);
  const [confirmDeleteConn, setConfirmDeleteConn] = useState<{id: string; name: string} | null>(null);

  // 消息查询参数
  const [queryPartition, setQueryPartition] = useState('all');
  const [queryOffset, setQueryOffset] = useState('latest');
  const [queryCustomOffset, setQueryCustomOffset] = useState('');
  const [queryTimestamp, setQueryTimestamp] = useState('');
  const [queryEndTimestamp, setQueryEndTimestamp] = useState('');
  const [queryKeyword, setQueryKeyword] = useState('');
  const [queryMaxMessages, setQueryMaxMessages] = useState(100);

  // 发送消息
  const [showProduceDialog, setShowProduceDialog] = useState(false);
  const [produceKey, setProduceKey] = useState('');
  const [produceValue, setProduceValue] = useState('');
  const [producePartition, setProducePartition] = useState('auto');
  const [producing, setProducing] = useState(false);

  // 初始加载连接列表
  useEffect(() => {
    loadConnections();
  }, [loadConnections]);

  // 连接成功后自动获取 topics
  useEffect(() => {
    if (isConnected) {
      fetchTopics();
    }
  }, [isConnected, fetchTopics]);

  // 搜索防抖
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // 切换到别的工具时卸载，断开当前 Kafka 连接（释放后端资源）
  const disconnectRef = useRef(disconnect);
  disconnectRef.current = disconnect;
  useEffect(() => () => { disconnectRef.current(); }, []);

  // 切换连接（含断开）时回到 Topic 列表页，不要停在旧连接的 Topic 详情页。
  // showTopicDetail/selectedTopic 是组件局部状态，不随 activeConnectionId 变化重置，
  // 不加这个 effect 切到 B 连接时仍会显示 A 连接的详情页。
  useEffect(() => {
    setShowTopicDetail(false);
    setSelectedTopic(null);
    clearMessages();
  }, [activeConnectionId, clearMessages]);

  // Topic 列表渐进式渲染：先显示前 50 条，剩余每 60ms 追加 50 条，避免一次性渲染卡顿
  const [visibleCount, setVisibleCount] = useState(50);

  // 消息列表虚拟滚动（@tanstack/react-virtual，支持 measureElement 动态行高，行内展开时行高变化也能正确虚拟化）
  const msgScrollRef = useRef<HTMLDivElement>(null);

  const activeConnection = connections.find(c => c.id === activeConnectionId);
  // 搜索关键词去前后空格，避免误输入空格导致匹配不到
  const trimmedSearch = debouncedSearch.trim();
  const filteredTopics = topics
    .filter(topic => topic.name.toLowerCase().includes(trimmedSearch.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  // 渐进式渲染：搜索/连接变化时回到前 50 条，之后每 60ms 追加 50 条直至全部
  useEffect(() => { setVisibleCount(50); }, [debouncedSearch, activeConnectionId, isConnected]);
  useEffect(() => {
    if (visibleCount >= filteredTopics.length) return;
    const t = setTimeout(() => setVisibleCount(c => Math.min(c + 50, filteredTopics.length)), 60);
    return () => clearTimeout(t);
  }, [visibleCount, filteredTopics.length]);

  // 新查询/切换 topic / 切换排序时复位选中与滚动位置，避免旧索引错位
  useEffect(() => {
    setExpandedMessage(null);
    setFullValueCache({});
    if (msgScrollRef.current) msgScrollRef.current.scrollTop = 0;
  }, [messages, selectedTopic, sortKey, sortAsc]);

  // 保存连接：仅持久化，不自动连接（避免无 broker 时弹出失败提示）。用户在列表里手动点连。
  const handleSaveAndConnect = async (config: KafkaConnectionConfig) => {
    await saveConnection(config);
    toast.success(`连接「${config.name}」已保存`);
    setShowConnectionDialog(false);
    setEditingConnection(null);
    return true;
  };

  const handleDisconnect = async () => {
    await disconnect();
    toast.success('已断开连接');
  };

  const handleDeleteConnection = async (id: string) => {
    const conn = connections.find(c => c.id === id);
    await deleteConnection(id);
    if (conn) toast.success(`连接「${conn.name}」已删除`);
  };

  // 发起连接：显示 connecting 加载态，rdkafka 建客户端有几秒延迟，避免"没反应"错觉
  const doConnect = async (id: string, config?: KafkaConnectionConfig) => {
    setConnectingId(id);
    try {
      const ok = await connect(id, config);
      if (!ok) toast.error('连接失败，请检查地址与认证配置');
      return ok;
    } finally {
      setConnectingId(null);
    }
  };

  const handleEditConnection = (config: KafkaConnectionConfig) => {
    setEditingConnection(config);
    setShowConnectionDialog(true);
  };

  const handleContextMenu = (e: React.MouseEvent, connectionId: string) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, connectionId });
  };

  useEffect(() => {
    const handleClick = () => setContextMenu(null);
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  const handleSelectTopic = (topic: KafkaTopicInfo) => {
    setSelectedTopic(topic);
    setShowTopicDetail(true);
    clearMessages();
    setQueryPartition('all');
    setQueryOffset('latest');
    setQueryCustomOffset('');
    setQueryTimestamp('');
    setQueryKeyword('');
    fetchTopicDetail(topic.name);
  };

  const handleQueryMessages = async () => {
    if (!selectedTopic) return;

    const keyword = queryKeyword.trim();

    // 选中的分区列表："全部" → topicDetail 里全部分区，否则单分区。
    // 旧实现"全部"时把 partition 写死成 0，多分区 topic 上其它分区永远查不到。
    const selectedPartitions: number[] = queryPartition && queryPartition !== 'all'
      ? [parseInt(queryPartition)]
      : (topicDetail?.partitions.map(p => p.id) ?? [0]);

    // 时间区间模式：start/end 用 datetime-local（精确到秒），转 ms 时间戳。
    // start 交给后端 offsets_for_times 按分区解析出起始 offset；end 由后端按时间戳上界过滤。
    const isTimeMode = queryOffset === 'time';
    let startTimestamp: number | null = null;
    let endTimestamp: number | null = null;
    if (isTimeMode) {
      const s = queryTimestamp ? new Date(queryTimestamp).getTime() : NaN;
      const e = queryEndTimestamp ? new Date(queryEndTimestamp).getTime() : NaN;
      if (Number.isNaN(s)) {
        toast.error('请填写起始时间');
        return;
      }
      startTimestamp = s;
      if (!Number.isNaN(e)) endTimestamp = e;
    }

    // 后端原始拉取窗口。带关键词时放大窗口（max*10）保证能从更大范围内筛出足够结果，无上限 cap
    //（旧实现 cap 5000 导致大条数关键词查询只扫到 5000 条，中间天数据全丢）；
    // 无关键词时窗口即等于用户要的条数。后端按此上限拉原始消息，扫到分区末尾自动停，前端再过滤+截断。
    // 时间区间模式：扫描整个 [start,end] 区间，窗口放大到 max*10（至少 50 万）作安全上限。
    // 后端优先用 offsets_for_times 直接跳到 start_ts（此时窗口大小无关）；
    // 若 offsets_for_times 失败兜底从 Beginning 扫，需窗口足够大才能越过 start_ts 之前的旧数据。
    const scanWindow = isTimeMode
      ? Math.max(queryMaxMessages * 10, 500000)
      : keyword
        ? Math.max(queryMaxMessages * 10, 1000)
        : queryMaxMessages;

    // 每个分区的起始 offset。哨兵：-1 = Beginning(最早, retention 安全)，-2 = End，>=0 = 显式。
    // "最新"按 scanWindow 往回算，这样带关键词时也能覆盖足够大的范围。
    // 时间区间模式下 startOffset 仅作占位（后端用 start_timestamp 解析覆盖），填 -1。
    const buildOffset = (partitionId: number): number => {
      if (isTimeMode) return -1;
      if (queryOffset === 'offset' && queryCustomOffset) {
        return parseInt(queryCustomOffset) || 0;
      }
      if (queryOffset === 'earliest') {
        return -1; // Offset::Beginning，避免 retention 后 offset 0 越界
      }
      if (queryOffset === 'latest') {
        const part = topicDetail?.partitions.find(p => p.id === partitionId);
        const end = part?.endOffset ?? 0;
        if (!end) return -1;
        // 窗口覆盖整个分区（含调大最大条数的情况）：从最早开始，retention 安全，
        // 也避免 seek 到 offset 0 但 log start > 0 的越界情况。
        if (scanWindow >= end) return -1;
        return Math.max(0, end - scanWindow);
      }
      return 0;
    };

    const assignments = selectedPartitions.map(id => ({ partition: id, startOffset: buildOffset(id) }));
    // order: "最新"取窗口内最新的 maxResults 条；"最早/指定 offset/时间区间"取最早的 maxResults 条。
    const order: 'latest' | 'earliest' = queryOffset === 'latest' ? 'latest' : 'earliest';
    const result = await fetchMessages(
      selectedTopic.name,
      assignments,
      scanWindow,
      keyword,
      queryMaxMessages,
      order,
      startTimestamp,
      endTimestamp,
    );
    if (!result.ok) {
      toast.error(`查询失败：${result.error || '未知错误'}`);
    }
  };

  const handleProduceMessage = async () => {
    if (!selectedTopic || !produceValue) return;
    setProducing(true);
    try {
      const success = await produceMessage(
        selectedTopic.name,
        produceKey || null,
        produceValue,
        producePartition && producePartition !== 'auto' ? parseInt(producePartition) : null
      );
      if (success) {
        toast.success('消息已发送');
        setShowProduceDialog(false);
        setProduceKey('');
        setProduceValue('');
        setProducePartition('auto');
        // 先刷新 topicDetail 拿到最新 endOffset，再查询；否则用旧水位算 offset，
        // 加上"全部"分区，新消息若落到非 0 分区会查不到。
        await fetchTopicDetail(selectedTopic.name);
        await handleQueryMessages();
      }
    } finally {
      setProducing(false);
    }
  };

  const handleBackToList = () => {
    setShowTopicDetail(false);
    setSelectedTopic(null);
    clearMessages();
  };

  const formatMessageContent = (value: string | null): React.ReactNode => {
    if (!value) return '';
    if (messageFormat === 'json') {
      try {
        const parsed = JSON.parse(value);
        return highlightJson(JSON.stringify(parsed, null, 2));
      } catch {
        return value;
      }
    }
    if (messageFormat === 'hex') {
      return Array.from(value).map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ');
    }
    if (messageFormat === 'xml') {
      return highlightXml(value);
    }
    return value;
  };

  const highlightJson = (json: string): React.ReactNode => {
    const lines = json.split('\n');
    return lines.map((line, i) => {
      const highlighted = line
        .replace(/("(?:[^"\\]|\\.)*")\s*:/g, '<span class="text-[#9cdcfe]">$1</span>:')
        .replace(/:\s*("(?:[^"\\]|\\.)*")/g, ': <span class="text-[#ce9178]">$1</span>')
        .replace(/:\s*(\d+\.?\d*)/g, ': <span class="text-[#b5cea8]">$1</span>')
        .replace(/:\s*(true|false|null)/g, ': <span class="text-[#569cd6]">$1</span>')
        .replace(/^(\s*)("(?:[^"\\]|\\.)*")(\s*$)/gm, '$1<span class="text-[#ce9178]">$2</span>$3');
      return <span key={i} dangerouslySetInnerHTML={{ __html: highlighted + '\n' }} />;
    });
  };

  const highlightXml = (xml: string): React.ReactNode => {
    let indent = 0;
    const lines = xml.replace(/></g, '>\n<').split('\n').map(line => {
      const trimmed = line.trim();
      if (trimmed.startsWith('</')) indent = Math.max(0, indent - 1);
      const indented = '  '.repeat(indent) + trimmed;
      if (trimmed.startsWith('<') && !trimmed.startsWith('</') && !trimmed.endsWith('/>') && !trimmed.includes('</')) indent++;
      return indented;
    });
    return lines.map((line, i) => {
      const highlighted = line
        .replace(/(<\/?)([\w:-]+)/g, '$1<span class="text-[#569cd6]">$2</span>')
        .replace(/([\w:-]+)=("(?:[^"\\]|\\.)*")/g, '<span class="text-[#9cdcfe]">$1</span>=<span class="text-[#ce9178]">$2</span>');
      return <span key={i} dangerouslySetInnerHTML={{ __html: highlighted + '\n' }} />;
    });
  };

  const formatTimestamp = (ts: number | null): string => new Date(ts ?? 0).toLocaleString();

  // 客户端排序后的展示列表（仅重排显示顺序，不改变查询窗口内容）
  const displayMessages = useMemo(() => {
    if (!sortKey) return messages;
    const arr = [...messages];
    arr.sort((a, b) => {
      const va = sortKey === 'offset' ? a.offset : (a.timestamp ?? 0);
      const vb = sortKey === 'offset' ? b.offset : (b.timestamp ?? 0);
      return sortAsc ? va - vb : vb - va;
    });
    return arr;
  }, [messages, sortKey, sortAsc]);

  // 虚拟滚动：estimateSize=41（折叠行高），measureElement 动态测量行内展开后的真实高度
  const msgVirtualizer = useVirtualizer({
    count: displayMessages.length,
    getScrollElement: () => msgScrollRef.current,
    estimateSize: () => 37,
    overscan: 20,
    measureElement: (el) => el.getBoundingClientRect().height,
  });
  const msgTotal = displayMessages.length;
  const selectedMsg = expandedMessage !== null ? displayMessages[expandedMessage] : null;

  // C1：展开行时，若该消息 value 被截断为预览且未缓存，按 (partition,offset) 取全文
  useEffect(() => {
    if (expandedMessage === null || !activeConnectionId || !selectedTopic) return;
    const msg = displayMessages[expandedMessage];
    if (!msg || !msg.valueTruncated) return;
    const key = `${msg.partition}:${msg.offset}`;
    if (fullValueCache[key] !== undefined) return;
    setLoadingFull(true);
    kafkaApi.fetchOne(activeConnectionId, selectedTopic.name, msg.partition, msg.offset)
      .then(res => {
        if (res.success && res.data) {
          setFullValueCache(prev => ({ ...prev, [key]: res.data!.value }));
        }
      })
      .catch(() => {})
      .finally(() => setLoadingFull(false));
  }, [expandedMessage, displayMessages, activeConnectionId, selectedTopic, fullValueCache]);

  // 展开行实际用于显示/复制的 value：已取回全文用全文，否则用预览
  const expandedValue = (msg: { partition: number; offset: number; value: string; valueTruncated: boolean }) => {
    if (!msg.valueTruncated) return msg.value;
    return fullValueCache[`${msg.partition}:${msg.offset}`] ?? msg.value;
  };

  // 点击列头切换排序：同$同一字段切换升降序，换字段默认升序
  const toggleSort = (key: 'offset' | 'time') => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(true); }
  };
  const sortIcon = (key: 'offset' | 'time') =>
    sortKey !== key ? <ArrowUpDown className="w-3 h-3 opacity-40" />
    : sortAsc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />;

  return (
    <div className="flex h-full">
      {/* 左侧：标题 + 连接列表（对齐 Redis 侧边栏风格） */}
      <div className="w-60 bg-sidebar flex flex-col">
        {/* 顶部标题区 */}
        <div className="px-[18px] pt-4 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-[30px] h-[30px] rounded-lg bg-cyan-500/10 border border-cyan-500/20 grid place-items-center text-cyan-400">
              <Layers className="w-4 h-4" strokeWidth={2} />
            </div>
            <div>
              <div className="text-sm font-semibold text-sidebar-foreground leading-tight">Kafka</div>
              <div className="text-[11px] text-muted-foreground/60 mt-0.5 flex items-center gap-1.5">
                <span className={`w-[7px] h-[7px] rounded-full ${connectingId ? 'bg-amber-400 animate-pulse' : isConnected ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]' : 'bg-muted-foreground/30'}`} />
                {connectingId ? '连接中...' : isConnected ? '已连接' : '未连接'}
              </div>
            </div>
          </div>
        </div>

        {/* 连接分组 */}
        <div className="px-3 pt-3 pb-2 flex items-center justify-between">
          <span className="text-sm font-semibold text-muted-foreground/70 tracking-wider uppercase">连接</span>
          <button
            onClick={() => { setEditingConnection(null); setShowConnectionDialog(true); }}
            className="p-1 rounded hover:bg-sidebar-accent text-sidebar-foreground/60 hover:text-cyan-400 transition-colors"
            title="新建连接"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* 连接列表 */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {connections.length === 0 && (
            <div className="text-center text-sm text-sidebar-foreground/40 py-8">
              暂无连接，点击 + 添加
            </div>
          )}
          {connections.map(conn => {
            const isActive = activeConnectionId === conn.id;
            const isActiveConnected = isActive && isConnected;
            return (
              <div
                key={conn.id}
                onClick={async () => {
                  if (isActiveConnected) { handleDisconnect(); return; }
                  await doConnect(conn.id, conn);
                }}
                onContextMenu={(e) => handleContextMenu(e, conn.id)}
                className={`rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-accent border-cyan-500/25'
                    : 'border-transparent hover:bg-secondary'
                }`}
              >
                <div className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className={`w-[7px] h-[7px] rounded-full shrink-0 ${
                      connectingId === conn.id ? 'bg-amber-400 animate-pulse'
                      : isActiveConnected ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.5)]'
                      : 'bg-muted-foreground/30'
                    }`} />
                    <span className={`text-sm font-medium truncate flex-1 ${isActive ? 'text-cyan-400' : 'text-sidebar-foreground/80'}`}>
                      {conn.name}
                    </span>
                  </div>
                  <div className="mt-0.5 ml-[15px] text-[11px] text-muted-foreground/50 font-mono truncate">
                    {conn.connectionType === 'bootstrap'
                      ? conn.bootstrapServers
                      : `${conn.zookeeperAddress}:${conn.zookeeperPort}`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 主内容区 */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {!activeConnection ? (
          <KafkaWelcomePage onAddConnection={() => { setEditingConnection(null); setShowConnectionDialog(true); }} />
        ) : !isConnected ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4">
            <div className="text-muted-foreground">连接未建立</div>
            <button
              onClick={() => connect(activeConnection.id)}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center gap-2"
            >
              <Power className="w-4 h-4" />
              连接
            </button>
          </div>
        ) : showTopicDetail && selectedTopic ? (
          /* Topic 详情页 */
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <button onClick={handleBackToList}
                className="h-9 px-4 rounded-md border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10 hover:border-cyan-500/60 text-sm font-medium transition-colors">
                返回
              </button>
              <span className="text-lg font-semibold text-foreground">{selectedTopic.name}</span>
              <span className="flex-1" />
              {topicDetail && (
                <>
                  <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-foreground/[0.04] border border-border">
                    <span className="text-muted-foreground/60">清理策略</span>
                    <span className="font-semibold">{topicDetail.configs['cleanup.policy'] || 'delete'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-foreground/[0.04] border border-border">
                    <span className="text-muted-foreground/60">保留</span>
                    <span className="font-semibold">{topicDetail.configs['retention.ms'] === '-1' ? '永久' : `${Math.floor(parseInt(topicDetail.configs['retention.ms'] || '0') / 86400000)} 天`}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-foreground/[0.04] border border-border">
                    <span className="text-muted-foreground/60">配置项</span>
                    <span className="font-semibold">{Object.keys(topicDetail.configs).length}</span>
                  </span>
                </>
              )}
            </div>
            <div className="flex-1 flex flex-col overflow-hidden px-4 pt-3 pb-4 gap-4">
              {/* Topic 信息：统计卡 + 分区面板（数据全部来自 kafka_get_topic_detail） */}
              {topicDetail ? (
                <div className="shrink-0 flex flex-col gap-3">
                  {(() => {
                    const ps = topicDetail.partitions;
                    const partitionCount = ps.length;
                    const replicationFactor = ps[0]?.replicas.length ?? 0;
                    const totalMessages = ps.reduce((s, p) => s + Math.max(0, p.endOffset - p.startOffset), 0);
                    const maxEnd = ps.reduce((m, p) => Math.max(m, p.endOffset), 0);
                    return (
                      <>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                          <TopicStatCard accent="#22d3ee" icon={<Layers className="w-[18px] h-[18px]" />} label="分区数" value={String(partitionCount)} sub="Partitions" />
                          <TopicStatCard accent="#3b82f6" icon={<Repeat className="w-[18px] h-[18px]" />} label="副本因子" value={String(replicationFactor)} sub="Replication" />
                          <TopicStatCard accent="#fbbf24" icon={<Hash className="w-[18px] h-[18px]" />} label="消息总量" value={formatCount(totalMessages)} sub={`${totalMessages} 条`} />
                          <TopicStatCard accent="#8b5cf6" icon={<ArrowUpToLine className="w-[18px] h-[18px]" />} label="最大 Offset" value={formatCount(maxEnd)} sub="end offset" />
                        </div>
                        <div className="bg-card rounded-lg border border-border overflow-hidden">
                          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                            <div className="text-sm font-semibold flex items-center gap-2">
                              分区详情
                              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-foreground/[0.06] text-muted-foreground">{partitionCount} 个分区</span>
                            </div>
                            <div className="flex items-center gap-3.5 text-[11px] text-muted-foreground/60">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: 'linear-gradient(90deg,#22d3ee,#3b82f6)' }} />
                                已写入区间
                              </span>
                              <span className="hidden sm:inline">格式：start → end</span>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 p-3.5 max-h-64 overflow-y-auto">
                            {ps.map(p => {
                              const pct = maxEnd > 0 ? Math.min(100, (p.endOffset / maxEnd) * 100) : 0;
                              return (
                                <div key={p.id} className="bg-secondary/40 rounded-[10px] border border-border px-3 py-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[15px] font-bold text-cyan-400 tabular-nums">P{p.id}</span>
                                    <span className="text-[10px] text-muted-foreground/60">Leader <b className="text-muted-foreground font-semibold">{p.leader}</b></span>
                                  </div>
                                  <div className="mt-2 h-[5px] rounded-full bg-foreground/[0.06] relative overflow-hidden">
                                    <span className="absolute top-0 bottom-0 rounded-full" style={{ left: 0, width: `${pct}%`, background: 'linear-gradient(90deg,#22d3ee,#3b82f6)' }} />
                                  </div>
                                  <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground/60 tabular-nums">
                                    <span className="font-semibold text-muted-foreground">{p.startOffset}</span>
                                    <span className="font-semibold text-muted-foreground">{p.endOffset}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div className="bg-card rounded-lg border border-border p-4 flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                  <span className="ml-2 text-sm text-muted-foreground">加载 Topic 详情...</span>
                </div>
              )}

              {/* 消息查询 */}
              <div className="shrink-0 bg-card rounded-lg border border-border p-4">
                <div className="text-sm font-medium mb-3">消息查询</div>
                <div className="flex flex-wrap gap-3 items-end">
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">关键词</label>
                    <input type="text" value={queryKeyword} onChange={e => setQueryKeyword(e.target.value)}
                      placeholder="搜索消息内容..." className="px-3 py-1.5 rounded-md border border-border bg-background text-sm w-[200px]" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">分区</label>
                    <Select value={queryPartition} onValueChange={setQueryPartition}>
                      <SelectTrigger className="h-9 text-sm min-w-[110px]"><SelectValue /></SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value="all">全部</SelectItem>
                        {topicDetail?.partitions.map(p => (
                          <SelectItem key={p.id} value={String(p.id)}>分区 {p.id}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">起始位置</label>
                    <Select value={queryOffset} onValueChange={setQueryOffset}>
                      <SelectTrigger className="h-9 text-sm w-[120px]"><SelectValue /></SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value="latest">最新</SelectItem>
                        <SelectItem value="earliest">最早</SelectItem>
                        <SelectItem value="offset">指定 Offset</SelectItem>
                        <SelectItem value="time">时间区间</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {queryOffset === 'offset' && (
                    <div>
                      <label className="text-xs text-muted-foreground block mb-1">Offset 值</label>
                      <input type="text" value={queryCustomOffset} onChange={e => setQueryCustomOffset(e.target.value)}
                        placeholder="例如：123456" className="px-3 py-1.5 rounded-md border border-border bg-background text-sm w-[140px]" />
                    </div>
                  )}
                  {queryOffset === 'time' && (
                    <div className="flex flex-col gap-1.5 w-full">
                      <label className="text-xs text-muted-foreground">时间区间（精确到秒）</label>
                      <div className="flex items-center gap-2">
                        <DateTimePicker value={queryTimestamp} onChange={setQueryTimestamp}
                          placeholder="起始时间" className="flex-1 min-w-0" />
                        <span className="text-muted-foreground/50 text-sm shrink-0 select-none">→</span>
                        <DateTimePicker value={queryEndTimestamp} onChange={setQueryEndTimestamp}
                          placeholder="结束时间" className="flex-1 min-w-0" />
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">最大条数</label>
                    <input type="number" value={queryMaxMessages} onChange={e => setQueryMaxMessages(parseInt(e.target.value) || 100)}
                      className="px-3 py-1.5 rounded-md border border-border bg-background text-sm w-28" />
                  </div>
                  <button onClick={handleQueryMessages} disabled={messagesLoading}
                    className="px-4 py-1.5 rounded-md bg-primary text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-60 flex items-center gap-2">
                    {messagesLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    查询
                  </button>
                  <button onClick={() => setShowProduceDialog(true)}
                    className="px-4 py-1.5 rounded-md bg-green-600 text-white text-sm hover:bg-green-700 flex items-center gap-2">
                    <Send className="w-3.5 h-3.5" />
                    发送消息
                  </button>
                </div>
              </div>

              {/* 消息列表（虚拟滚动） */}
              {messagesLoading && messages.length === 0 ? (
                <div className="bg-card rounded-lg border border-border flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                  <span className="ml-2 text-sm text-muted-foreground">查询消息中...</span>
                </div>
              ) : messages.length > 0 ? (
                <div className="flex-1 min-h-0 bg-card rounded-lg border border-border overflow-hidden flex flex-col">
                  <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      共 {msgTotal} 条消息{messagesLoading ? '（查询中...）' : ''}
                      {selectedMsg ? ` · 已选中 Offset ${selectedMsg.offset}` : ''}
                    </span>
                    {selectedMsg && (
                      <button onClick={() => setExpandedMessage(null)}
                        className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                        <X className="w-3 h-3" />关闭详情
                      </button>
                    )}
                  </div>
                  <div className="px-4 py-2.5 grid grid-cols-[70px_120px_140px_180px_80px_1fr] gap-3 bg-muted/30 border-b border-border">
                    <span className="text-sm font-medium text-muted-foreground">分区</span>
                    <button onClick={() => toggleSort('offset')}
                      className="text-sm font-medium text-muted-foreground hover:text-foreground flex items-center gap-1">
                      Offset{sortIcon('offset')}
                    </button>
                    <span className="text-sm font-medium text-muted-foreground">Key</span>
                    <button onClick={() => toggleSort('time')}
                      className="text-sm font-medium text-muted-foreground hover:text-foreground flex items-center gap-1">
                      时间{sortIcon('time')}
                    </button>
                    <span className="text-sm font-medium text-muted-foreground">大小</span>
                    <span className="text-sm font-medium text-muted-foreground">Message</span>
                  </div>
                  <div ref={msgScrollRef} className="flex-1 min-h-0 overflow-y-auto relative">
                    <div style={{ height: msgVirtualizer.getTotalSize(), position: 'relative' }}>
                      {msgVirtualizer.getVirtualItems().map((vi) => {
                        const msg = displayMessages[vi.index];
                        const isSelected = expandedMessage === vi.index;
                        return (
                          <div
                            key={vi.key}
                            data-index={vi.index}
                            ref={msgVirtualizer.measureElement}
                            className="absolute left-0 right-0 border-b border-border"
                            style={{ top: 0, transform: `translateY(${vi.start}px)` }}
                          >
                            <div
                              onClick={() => setExpandedMessage(isSelected ? null : vi.index)}
                              className={`px-4 py-2 grid grid-cols-[70px_120px_140px_180px_80px_1fr] gap-3 items-center cursor-pointer text-sm ${isSelected ? 'bg-accent' : 'hover:bg-accent/50'}`}
                            >
                              <span className="font-mono text-sm text-muted-foreground">{msg.partition}</span>
                              <span className="font-mono text-sm text-muted-foreground">{msg.offset}</span>
                              <span className="font-mono text-sm truncate text-amber-500" title={msg.key || ''}>{msg.key || '-'}</span>
                              <span className="text-sm text-muted-foreground">{formatTimestamp(msg.timestamp)}</span>
                              <span className="text-sm text-muted-foreground">{msg.size ? `${msg.size} B` : '-'}</span>
                              <span className="font-mono text-sm truncate text-foreground">{msg.value ? msg.value.substring(0, 120) : '(empty)'}</span>
                            </div>
                            {isSelected && (
                              <div className="px-4 py-3 bg-muted/30">
                                <div className="flex items-center justify-between mb-2">
                                  <span className="text-xs text-muted-foreground">
                                    Partition: {msg.partition} | Offset: {msg.offset} | Key: {msg.key || '(none)'} | Size: {msg.size || 0} B
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <div className="flex gap-1 bg-muted rounded-md p-0.5">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          copyToClipboard(expandedValue(msg) || '');
                                          setCopied(true);
                                          setTimeout(() => setCopied(false), 1500);
                                          toast.success('已复制消息内容');
                                        }}
                                        title="复制消息内容"
                                        className="inline-flex items-center justify-center px-2 py-0.5 text-xs rounded text-muted-foreground hover:text-foreground hover:bg-background transition-colors"
                                      >
                                        {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                                      </button>
                                      {(['text', 'json', 'hex', 'xml'] as const).map(fmt => (
                                        <button key={fmt} onClick={(e) => { e.stopPropagation(); setMessageFormat(fmt); }}
                                          className={`px-2 py-0.5 text-xs rounded ${messageFormat === fmt ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
                                          {fmt.toUpperCase()}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                                <pre className="bg-[#1e1e1e] text-[#d4d4d4] rounded-lg p-3 text-xs font-mono overflow-auto max-h-[70vh]">
                                  {loadingFull && msg.valueTruncated && fullValueCache[`${msg.partition}:${msg.offset}`] === undefined
                                    ? '加载全文...'
                                    : formatMessageContent(expandedValue(msg))}
                                </pre>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          /* Topic 列表页 */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* 标题区 */}
            <div className="p-4 flex items-center gap-3.5">
              <div className="flex items-baseline gap-2.5">
                <h1 className="text-xl font-semibold tracking-tight text-foreground m-0">Topic 列表</h1>
                <span className="text-[13px] text-muted-foreground">共 <b className="text-foreground font-semibold">{filteredTopics.length}</b> 个</span>
              </div>
              <span className="flex-1" />
              <button onClick={() => fetchTopics()}
                className="h-9 px-4 rounded-md border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] inline-flex items-center gap-1.5 transition-colors">
                <RefreshCw className="w-3.5 h-3.5" />刷新
              </button>
              <button onClick={() => setShowNewTopicDialog(true)}
                className="h-9 px-4 rounded-md border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10 hover:border-cyan-500/60 text-sm font-medium transition-colors">
                新建 Topic
              </button>
            </div>
            {/* 搜索 - 固定不滚动 */}
            <div className="px-4 pb-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  placeholder="搜索 Topic 名称…"
                  className="w-full pl-9 pr-3 py-2.5 rounded-[10px] border border-border bg-card text-sm outline-none focus:border-cyan-500/50 focus:ring-2 focus:ring-cyan-500/15" />
              </div>
            </div>
            {/* 列表 - 仅此区域滚动，隐藏滚动条 */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {topicsLoading && filteredTopics.length === 0 ? (
                <div className="flex items-center justify-center gap-2 text-muted-foreground py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                  <span className="text-sm">加载 Topic 列表...</span>
                </div>
              ) : filteredTopics.length === 0 ? (
                <div className="text-center text-muted-foreground py-12">
                  {searchQuery ? '未找到匹配的 Topic' : '暂无 Topic'}
                </div>
              ) : (
                <div className="bg-card rounded-lg border border-border overflow-hidden">
                  <div className="grid grid-cols-[1fr_110px_110px_44px] gap-4 px-4 py-2.5 bg-foreground/[0.03] border-b border-border text-[11px] text-muted-foreground/80 uppercase tracking-wider">
                    <span>Topic 名称</span>
                    <span className="text-right">分区</span>
                    <span className="text-right">副本</span>
                    <span />
                  </div>
                  {filteredTopics.slice(0, visibleCount).map(topic => (
                    <div key={topic.name}
                      onClick={() => handleSelectTopic(topic)}
                      className="group grid grid-cols-[1fr_110px_110px_44px] gap-4 items-center px-4 py-3 border-b border-border last:border-0 hover:bg-foreground/[0.04] transition-colors cursor-pointer">
                      <span className="text-sm font-medium text-cyan-400 group-hover:text-cyan-300 truncate transition-colors">{topic.name}</span>
                      <span className="text-right">
                        <span className="inline-flex items-center text-xs px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 tabular-nums">{topic.partitions}</span>
                      </span>
                      <span className="text-right">
                        <span className="inline-flex items-center text-xs px-2.5 py-0.5 rounded-full bg-green-500/15 text-green-400 tabular-nums">{topic.replicationFactor}</span>
                      </span>
                      <span className="flex justify-end">
                        <button onClick={(e) => { e.stopPropagation(); setConfirmDelete({ topicName: topic.name }); }}
                          title="删除"
                          className="w-[30px] h-[30px] rounded-lg grid place-items-center text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    </div>
                  ))}
                  {visibleCount < filteredTopics.length && (
                    <div className="flex items-center justify-center gap-2 py-2.5 text-xs text-muted-foreground border-t border-border">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      加载更多 ({visibleCount}/{filteredTopics.length})
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 右键菜单 */}
      {contextMenu && (
        <div className="fixed bg-popover border border-border rounded-lg shadow-lg py-1 z-50 min-w-[140px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}>
          {activeConnectionId === contextMenu.connectionId && isConnected ? (
            <button className="w-full px-3 py-1.5 text-sm text-left text-amber-500 hover:bg-amber-500/10 flex items-center gap-2"
              onClick={() => { handleDisconnect(); setContextMenu(null); }}>
              <PowerOff className="w-3.5 h-3.5" />断开连接
            </button>
          ) : (
            <button className="w-full px-3 py-1.5 text-sm text-left text-emerald-500 hover:bg-emerald-500/10 flex items-center gap-2"
              onClick={async () => {
                const conn = connections.find(c => c.id === contextMenu.connectionId);
                await doConnect(contextMenu.connectionId, conn);
                setContextMenu(null);
              }}>
              <Power className="w-3.5 h-3.5" />连接
            </button>
          )}
          <div className="border-t border-border my-1" />
          <button className="w-full px-3 py-1.5 text-sm text-left hover:bg-accent flex items-center gap-2"
            onClick={() => {
              const conn = connections.find(c => c.id === contextMenu.connectionId);
              if (conn) handleEditConnection(conn);
              setContextMenu(null);
            }}>
            <Edit className="w-3.5 h-3.5" />编辑
          </button>
          <div className="border-t border-border my-1" />
          <button className="w-full px-3 py-1.5 text-sm text-left hover:bg-accent text-red-500 flex items-center gap-2"
            onClick={() => {
              const conn = connections.find(c => c.id === contextMenu.connectionId);
              if (conn) setConfirmDeleteConn({ id: conn.id, name: conn.name });
              setContextMenu(null);
            }}>
            <Trash2 className="w-3.5 h-3.5" />删除
          </button>
        </div>
      )}

      {/* 连接对话框 */}
      {showConnectionDialog && (
        <ConnectionDialog
          config={editingConnection}
          onClose={() => { setShowConnectionDialog(false); setEditingConnection(null); }}
          onSave={handleSaveAndConnect}
        />
      )}

      {/* 新建 Topic 对话框 */}
      {showNewTopicDialog && (
        <NewTopicDialog
          onClose={() => setShowNewTopicDialog(false)}
          onCreate={async (name, partitions, replicationFactor, configs) => {
            const success = await createTopic(name, partitions, replicationFactor, configs);
            if (success) {
              toast.success(`Topic「${name}」已创建`);
              setShowNewTopicDialog(false);
            }
            return { success };
          }}
        />
      )}

      {/* 删除确认 */}
      {confirmDelete && (
        <AlertDialog open onOpenChange={(open: boolean) => { if (!open) setConfirmDelete(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>确认删除 Topic</AlertDialogTitle>
              <AlertDialogDescription>确定要删除 Topic「{confirmDelete.topicName}」吗？此操作不可撤销。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction onClick={async () => {
                const ok = await deleteTopic(confirmDelete.topicName);
                if (ok) {
                  toast.success(`Topic「${confirmDelete.topicName}」已删除`);
                  setConfirmDelete(null);
                } else {
                  toast.error(`删除 Topic「${confirmDelete.topicName}」失败`);
                }
              }} className="bg-red-500 hover:bg-red-600 text-white">确认删除</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* 发送消息对话框 */}
      {showProduceDialog && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowProduceDialog(false)}>
          <div className="bg-card border border-border rounded-xl w-[560px]" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="text-base font-semibold">发送消息到 {selectedTopic?.name}</h3>
              <button onClick={() => setShowProduceDialog(false)} className="w-7 h-7 rounded-md hover:bg-accent flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="text-sm text-muted-foreground block mb-1.5">Key（可选）</label>
                <input type="text" value={produceKey} onChange={e => setProduceKey(e.target.value)}
                  placeholder="消息 Key，用于分区路由" className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
              </div>
              <div>
                <label className="text-sm text-muted-foreground block mb-1.5">分区（可选）</label>
                <Select value={producePartition} onValueChange={setProducePartition}>
                  <SelectTrigger className="w-full h-9 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="auto">自动选择（有 Key 时按 Key hash）</SelectItem>
                    {topicDetail?.partitions.map(p => (
                      <SelectItem key={p.id} value={String(p.id)}>分区 {p.id}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm text-muted-foreground block mb-1.5">消息内容</label>
                <textarea value={produceValue} onChange={e => setProduceValue(e.target.value)}
                  placeholder="输入消息内容..." rows={6}
                  className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm font-mono resize-none" />
              </div>
            </div>
            <div className="p-5 border-t border-border flex justify-end gap-2">
              <button onClick={() => setShowProduceDialog(false)}
                className="px-4 py-2 rounded-md border border-border text-sm hover:bg-accent">取消</button>
              <button onClick={handleProduceMessage} disabled={producing || !produceValue}
                className="px-4 py-2 rounded-md bg-green-600 text-white text-sm hover:bg-green-700 disabled:opacity-50 flex items-center gap-2">
                {producing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <Send className="w-3.5 h-3.5" />发送
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 删除连接确认 */}
      {confirmDeleteConn && (
        <AlertDialog open onOpenChange={(open: boolean) => { if (!open) setConfirmDeleteConn(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>删除连接</AlertDialogTitle>
              <AlertDialogDescription>确定删除连接「{confirmDeleteConn.name}」吗？此操作不可撤销。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction onClick={async () => { await handleDeleteConnection(confirmDeleteConn.id); setConfirmDeleteConn(null); }} className="bg-red-500 hover:bg-red-600 text-white">确认删除</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

// ============ 连接对话框 ============
function ConnectionDialog({ config, onClose, onSave }: {
  config: KafkaConnectionConfig | null;
  onClose: () => void;
  onSave: (config: KafkaConnectionConfig) => Promise<boolean>;
}) {
  const [name, setName] = useState(config?.name || '');
  const [connectionType, setConnectionType] = useState<'bootstrap' | 'zookeeper'>(config?.connectionType || 'bootstrap');
  const [bootstrapServers, setBootstrapServers] = useState(config?.bootstrapServers || '');
  const [zookeeperAddress, setZookeeperAddress] = useState(config?.zookeeperAddress || '');
  const [zookeeperPort, setZookeeperPort] = useState(config?.zookeeperPort?.toString() || '2181');
  const [zookeeperChroot, setZookeeperChroot] = useState(config?.zookeeperChroot || '');
  const [authType, setAuthType] = useState<KafkaConnectionConfig['authType']>(config?.authType || 'none');
  const [saslUsername, setSaslUsername] = useState(config?.saslUsername || '');
  const [saslPassword, setSaslPassword] = useState(config?.saslPassword || '');
  const [sslEnabled, setSslEnabled] = useState(config?.sslEnabled || false);
  const [saving, setSaving] = useState(false);

  const buildConfig = (): KafkaConnectionConfig => {
    const id = config?.id || generateId();
    return {
      id,
      name,
      connectionType,
      bootstrapServers: connectionType === 'bootstrap' ? bootstrapServers : bootstrapServers,
      zookeeperAddress: connectionType === 'zookeeper' ? zookeeperAddress : undefined,
      zookeeperPort: connectionType === 'zookeeper' ? parseInt(zookeeperPort) || 2181 : undefined,
      zookeeperChroot: connectionType === 'zookeeper' ? zookeeperChroot || undefined : undefined,
      authType,
      saslUsername: authType !== 'none' ? saslUsername : undefined,
      saslPassword: authType !== 'none' ? saslPassword : undefined,
      sslEnabled,
    };
  };

  const handleSave = async () => {
    if (!name.trim()) return;
    if (connectionType === 'bootstrap' && !bootstrapServers.trim()) return;
    setSaving(true);
    await onSave(buildConfig());
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-card border border-border rounded-xl w-[560px] max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b border-border flex items-center justify-between">
          <h3 className="text-base font-semibold">{config ? '编辑连接' : '新建 Kafka 连接'}</h3>
          <button onClick={onClose} className="w-7 h-7 rounded-md hover:bg-accent flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="text-sm font-medium block mb-1.5">连接名称 <span className="text-red-500">*</span></label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="例如：生产环境 Kafka"
              className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5">连接方式</label>
            <Select value={connectionType} onValueChange={v => setConnectionType(v as 'bootstrap' | 'zookeeper')}>
              <SelectTrigger className="w-full h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="bootstrap">Bootstrap (推荐)</SelectItem>
                <SelectItem value="zookeeper">Zookeeper</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {connectionType === 'bootstrap' ? (
            <div>
              <label className="text-sm font-medium block mb-1.5">Bootstrap Servers <span className="text-red-500">*</span></label>
              <input type="text" value={bootstrapServers} onChange={e => setBootstrapServers(e.target.value)}
                placeholder="例如：kafka1:9092,kafka2:9092"
                className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
              <p className="text-xs text-muted-foreground mt-1">多个地址用逗号分隔</p>
            </div>
          ) : (
            <>
              <div>
                <label className="text-sm font-medium block mb-1.5">Zookeeper 地址 <span className="text-red-500">*</span></label>
                <input type="text" value={zookeeperAddress} onChange={e => setZookeeperAddress(e.target.value)}
                  placeholder="例如：192.168.1.100" className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1.5">Zookeeper 端口</label>
                <input type="text" value={zookeeperPort} onChange={e => setZookeeperPort(e.target.value)}
                  placeholder="2181" className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1.5">Chroot 路径（可选）</label>
                <input type="text" value={zookeeperChroot} onChange={e => setZookeeperChroot(e.target.value)}
                  placeholder="例如：/kafka" className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1.5">Bootstrap Servers（实际连接用）</label>
                <input type="text" value={bootstrapServers} onChange={e => setBootstrapServers(e.target.value)}
                  placeholder="例如：kafka1:9092,kafka2:9092"
                  className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
              </div>
            </>
          )}
          {/* 认证 */}
          <div className="bg-muted/30 rounded-lg p-4">
            <label className="text-sm font-medium block mb-2">认证配置</label>
            <Select value={authType} onValueChange={v => setAuthType(v as KafkaConnectionConfig['authType'])}>
              <SelectTrigger className="w-full h-9 text-sm mb-3"><SelectValue /></SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="none">无认证</SelectItem>
                <SelectItem value="sasl_plain">SASL/PLAIN</SelectItem>
                <SelectItem value="sasl_scram_sha256">SASL/SCRAM-SHA-256</SelectItem>
                <SelectItem value="sasl_scram_sha512">SASL/SCRAM-SHA-512</SelectItem>
                <SelectItem value="gssapi">GSSAPI (Kerberos)</SelectItem>
                <SelectItem value="oauthbearer">OAUTHBEARER</SelectItem>
              </SelectContent>
            </Select>
            {(authType === 'sasl_plain' || authType === 'sasl_scram_sha256' || authType === 'sasl_scram_sha512') && (
              <div className="space-y-3 bg-background rounded-md p-3 border border-border">
                <input type="text" value={saslUsername} onChange={e => setSaslUsername(e.target.value)}
                  placeholder="用户名" className="w-full px-3 py-2 rounded-md border border-border text-sm" />
                <input type="password" value={saslPassword} onChange={e => setSaslPassword(e.target.value)}
                  placeholder="密码" className="w-full px-3 py-2 rounded-md border border-border text-sm" />
              </div>
            )}
            {authType === 'none' && <p className="text-xs text-muted-foreground italic">无需额外配置</p>}
          </div>
          <button
            type="button"
            onClick={() => setSslEnabled(!sslEnabled)}
            className="flex items-center gap-3 cursor-pointer select-none"
          >
            <span className={`relative w-9 h-5 rounded-full transition-colors ${sslEnabled ? 'bg-cyan-500' : 'bg-muted-foreground/30'}`}>
              <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${sslEnabled ? 'translate-x-4' : ''}`} />
            </span>
            <span className="text-sm">启用 SSL/TLS</span>
          </button>
        </div>
        <div className="p-5 border-t border-border flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-md border border-border text-sm hover:bg-accent">取消</button>
          <button onClick={handleSave} disabled={saving}
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}保存
          </button>
        </div>
      </div>
    </div>
  );
}

// ============ 新建 Topic 对话框 ============
function NewTopicDialog({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (name: string, partitions: number, replicationFactor: number, configs?: Record<string, string>) => Promise<{ success: boolean }>;
}) {
  const [name, setName] = useState('');
  const [partitions, setPartitions] = useState('');
  const [replicationFactor, setReplicationFactor] = useState('');
  const [cleanupPolicy, setCleanupPolicy] = useState('delete');
  const [retentionDays, setRetentionDays] = useState('-1');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!name.trim() || !partitions || !replicationFactor) return;
    setCreating(true);
    setError(null);
    try {
      const configs: Record<string, string> = {
        'cleanup.policy': cleanupPolicy,
        'retention.ms': retentionDays === '' || retentionDays === '-1' ? '-1' : String(parseInt(retentionDays) * 86400000),
      };
      const result = await onCreate(name, parseInt(partitions), parseInt(replicationFactor), configs);
      if (!result.success) setError('创建失败，请检查连接状态和参数');
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-card border border-border rounded-xl w-[440px]" onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b border-border flex items-center justify-between">
          <h3 className="text-base font-semibold">新建 Topic</h3>
          <button onClick={onClose} className="w-7 h-7 rounded-md hover:bg-accent flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="text-sm font-medium block mb-1.5">Topic 名称 <span className="text-red-500">*</span></label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="例如：user-events"
              className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5">分区数 <span className="text-red-500">*</span></label>
            <input type="number" value={partitions} onChange={e => setPartitions(e.target.value)} placeholder="例如：3" min={1}
              className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5">副本数 <span className="text-red-500">*</span></label>
            <input type="number" value={replicationFactor} onChange={e => setReplicationFactor(e.target.value)} placeholder="例如：1" min={1}
              className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5">清理策略</label>
            <Select value={cleanupPolicy} onValueChange={setCleanupPolicy}>
              <SelectTrigger className="w-full h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="delete">delete - 过期删除</SelectItem>
                <SelectItem value="compact">compact - 日志压缩</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5">保留时间（天）</label>
            <input type="number" value={retentionDays} onChange={e => setRetentionDays(e.target.value)} placeholder="-1"
              className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm" />
            <p className="text-xs text-muted-foreground mt-1">-1 表示永久保留</p>
          </div>
          {error && (
            <div className="flex items-center gap-2 text-sm text-red-500 bg-red-500/10 rounded-md px-3 py-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />{error}
            </div>
          )}
        </div>
        <div className="p-5 border-t border-border flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-md border border-border text-sm hover:bg-accent">取消</button>
          <button onClick={handleCreate} disabled={creating || !name.trim() || !partitions || !replicationFactor}
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5">
            {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}创建
          </button>
        </div>
      </div>
    </div>
  );
}
