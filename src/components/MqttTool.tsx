import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useMqtt, generateId, generateClientId } from '@/contexts/MqttContext';
import type { MqttConnectionConfig, MqttFolder, Subscription, ReceivedMessage, SentMessage, LogEntry, SavedMessage, SavedMessageFolder } from '@/contexts/MqttContext';
import { mqttApi } from '@/lib/ipc';
import { Radio, FolderPlus, Plus, ChevronDown, ChevronRight, X, RefreshCw, Send, RotateCcw, Paperclip, Settings, Play, Square, Folder, Edit, Trash2, Plug, Unplug, Pause, MessageSquare, FileText, Copy, Maximize2, Check } from 'lucide-react';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { toast } from 'sonner';

// 后端 MqttEvent（serde tag = "type"）转发的 Tauri 事件载荷
type MqttBackendEvent = {
  type: 'Connected' | 'Disconnected' | 'Message' | 'Subscribed' | 'Unsubscribed' | 'Error';
  connection_id: string;
  topic?: string;
  payload?: string;
  qos?: number;
  retain?: boolean;
  reason?: string;
  message?: string;
};

// ===== Tree Node Component =====
// 载荷格式化：能解析为 JSON 则美化，否则原样返回
function formatPayload(payload: string): { text: string; isJson: boolean; parsed: unknown } {
  const trimmed = payload.trim();
  if (!trimmed) return { text: payload, isJson: false, parsed: undefined };
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null) return { text: payload, isJson: false, parsed: undefined };
    return { text: JSON.stringify(parsed, null, 2), isJson: true, parsed };
  } catch {
    return { text: payload, isJson: false, parsed: undefined };
  }
}

// 把已保存消息的文件夹树扁平化为带缩进的可选列表（根分组在前，子分组缩进）
function flattenSavedFolders(folders: SavedMessageFolder[]): { id: string; label: string }[] {
  const byId = new Map(folders.map(f => [f.id, f]));
  const result: { id: string; label: string }[] = [];
  const visit = (folder: SavedMessageFolder, depth: number) => {
    result.push({ id: folder.id, label: '　'.repeat(depth) + folder.name });
    for (const c of folder.children) {
      if (typeof c === 'string') {
        const child = byId.get(c);
        if (child) visit(child, depth + 1);
      }
    }
  };
  const allChildIds = new Set<string>();
  folders.forEach(f => f.children.forEach(c => { if (typeof c === 'string') allChildIds.add(c); }));
  folders.filter(f => !allChildIds.has(f.id)).forEach(f => visit(f, 0));
  return result;
}

// JSON 语法高亮渲染（递归）
function renderJsonHighlighted(value: unknown, indent = 0): ReactNode {
  const pad = '  '.repeat(indent);
  const padInner = '  '.repeat(indent + 1);
  if (value === null) return <span className="text-red-500">null</span>;
  if (typeof value === 'boolean') return <span className="text-purple-500">{String(value)}</span>;
  if (typeof value === 'number') return <span className="text-amber-500">{String(value)}</span>;
  if (typeof value === 'string') return <span className="text-emerald-500">&quot;{value}&quot;</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <>[]</>;
    return (<>{'[\n'}{value.map((item, i) => <span key={i}>{padInner}{renderJsonHighlighted(item, indent + 1)}{i < value.length - 1 ? ',' : ''}{'\n'}</span>)}{pad}{']'}</>);
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <>{'{}'}</>;
    return (<>{'{\n'}{entries.map(([k, v], i) => <span key={`${k}:${i}`}>{padInner}<span className="text-sky-500">&quot;{k}&quot;</span>: {renderJsonHighlighted(v, indent + 1)}{i < entries.length - 1 ? ',' : ''}{'\n'}</span>)}{pad}{'}'}</>);
  }
  return String(value);
}
interface TreeNodeProps {
  item: MqttFolder | SavedMessageFolder | string;
  level: number;
  type: 'connection' | 'savedMessage';
  onSelect: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, id: string, isFolder: boolean) => void;
  selectedId: string | null;
  expandedFolders: Set<string>;
  toggleFolder: (id: string) => void;
  getConnection?: (id: string) => MqttConnectionConfig | undefined;
  getSavedMessage?: (id: string) => SavedMessage | undefined;
  connectionStatus?: Record<string, 'connected' | 'disconnected' | 'reconnecting'>;
}

// 主题感知的复选框：替代原生 checkbox，深海/浅色下都清晰，划过变手
function StyledCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} className="flex items-center gap-1.5 cursor-pointer text-foreground text-xs group select-none">
      <span className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${checked ? 'bg-teal-500 border-teal-500 text-white' : 'border-border bg-background group-hover:border-teal-400'}`}>
        {checked && <Check className="w-3 h-3" strokeWidth={3} />}
      </span>
      {label}
    </button>
  );
}

function TreeNode({ item, level, type, onSelect, onContextMenu, selectedId, expandedFolders, toggleFolder, getConnection, getSavedMessage, connectionStatus }: TreeNodeProps) {
  const isFolder = typeof item !== 'string';
  const id = isFolder ? item.id : item;
  const isExpanded = expandedFolders.has(id);

  if (isFolder) {
    const folder = item as MqttFolder | SavedMessageFolder;
    return (
      <div>
        <div
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md cursor-pointer hover:bg-muted/50 text-sm`}
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={() => toggleFolder(id)}
          onContextMenu={(e) => onContextMenu(e, id, true)}
        >
          {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
          <Folder className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
          <span className="truncate text-foreground">{folder.name}</span>
        </div>
        {isExpanded && folder.children.map((child) => (
          <TreeNode
            key={typeof child === 'string' ? child : child.id}
            item={child}
            level={level + 1}
            type={type}
            onSelect={onSelect}
            onContextMenu={onContextMenu}
            selectedId={selectedId}
            expandedFolders={expandedFolders}
            toggleFolder={toggleFolder}
            getConnection={getConnection}
            getSavedMessage={getSavedMessage}
            connectionStatus={connectionStatus}
          />
        ))}
      </div>
    );
  }

  // Leaf node (connection or saved message)
  if (type === 'connection') {
    const conn = getConnection?.(item as string);
    if (!conn) return null;
    const isSelected = selectedId === conn.id;
    const isConnected = connectionStatus?.[conn.id] === 'connected';
    return (
      <div
        className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer text-sm ${isSelected ? 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-l-2 border-teal-500' : 'hover:bg-muted/50'}`}
        style={{ paddingLeft: `${level * 12 + 8}px` }}
        onClick={() => onSelect(conn.id)}
        onContextMenu={(e) => onContextMenu(e, conn.id, false)}
      >
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isConnected ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
        <span className="truncate">{conn.name || `${conn.host}:${conn.port}`}</span>
      </div>
    );
  }

  // Saved message leaf
  const msg = getSavedMessage?.(item as string);
  if (!msg) return null;
  return (
    <div
      className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer text-sm hover:bg-muted/50`}
      style={{ paddingLeft: `${level * 12 + 8}px` }}
      onClick={() => onSelect(msg.id)}
      onContextMenu={(e) => onContextMenu(e, msg.id, false)}
    >
      <MessageSquare className="w-3 h-3 text-muted-foreground flex-shrink-0" />
      <span className="truncate">{msg.name}</span>
    </div>
  );
}

// Tree renderer for connections with folder support
function TreeRenderer({ allFolders, connections, connectionStatus, currentConnectionId, currentView, expandedFolders, selectedFolderId, onToggleFolder, onSelectFolder, onSelectConnection, onContextMenu, onMoveConnection, onMoveFolder, depth, currentFolderId }: {
  allFolders: MqttFolder[];
  connections: MqttConnectionConfig[];
  connectionStatus: Record<string, 'connected' | 'disconnected' | 'reconnecting'>;
  currentConnectionId: string | null;
  currentView: string;
  expandedFolders: Set<string>;
  selectedFolderId: string | null;
  onToggleFolder: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onSelectConnection: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, id: string, isFolder: boolean) => void;
  onMoveConnection: (connId: string, targetFolderId: string | null) => void;
  onMoveFolder: (folderId: string, targetFolderId: string | null) => void;
  depth: number;
  currentFolderId?: string | null;
}) {
  let folders: MqttFolder[] = [];
  let rootConns: MqttConnectionConfig[] = [];

  if (!currentFolderId) {
    // Root level: show folders not nested inside any other folder, and connections not in any folder
    folders = allFolders.filter(f => !allFolders.some(pf => pf.children.includes(f.id)));
    const allFolderChildIds = allFolders.flatMap(f => f.children.filter(c => typeof c === 'string'));
    rootConns = connections.filter(c => !allFolderChildIds.includes(c.id));
  } else {
    // Inside a specific folder: show its direct child folders and direct child connections
    const parentFolder = allFolders.find(f => f.id === currentFolderId);
    if (parentFolder) {
      folders = parentFolder.children
        .filter(c => typeof c === 'string' && allFolders.some(f => f.id === c))
        .map(c => allFolders.find(f => f.id === c)!)
        .filter(Boolean);
      rootConns = connections.filter(c => parentFolder.children.includes(c.id));
    }
  }

  return (
    <>
      {folders.map(folder => {
        const isSelected = selectedFolderId === folder.id;
        return (
        <div key={folder.id}>
          <div
            data-folder-row="1"
            className={`px-2 py-2 mx-1 text-sm flex items-center gap-1.5 cursor-pointer rounded-md transition-colors ${isSelected ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20' : 'text-muted-foreground hover:bg-muted border border-transparent'}`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            onClick={() => onSelectFolder(folder.id)}
            onDoubleClick={() => onToggleFolder(folder.id)}
            onContextMenu={(e) => onContextMenu(e, folder.id, true)}
            draggable
            onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'folder', id: folder.id })); }}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); try { const d = JSON.parse(e.dataTransfer.getData('text/plain')); if (d.kind === 'conn') onMoveConnection(d.id, folder.id); else if (d.kind === 'folder') onMoveFolder(d.id, folder.id); } catch { /* ignore */ } }}
          >
            <ChevronRight className={`w-3.5 h-3.5 transition-transform shrink-0 ${expandedFolders.has(folder.id) ? 'rotate-90' : ''}`} onClick={(e) => { e.stopPropagation(); onToggleFolder(folder.id); }} />
            <Folder className={`w-4 h-4 shrink-0 ${isSelected ? 'text-blue-500 dark:text-blue-400' : 'text-blue-500/60 dark:text-blue-400/60'}`} />
            <span className="truncate font-medium">{folder.name}</span>
          </div>
          {expandedFolders.has(folder.id) && (
            <TreeRenderer
              allFolders={allFolders}
              connections={connections}
              connectionStatus={connectionStatus}
              currentConnectionId={currentConnectionId}
              currentView={currentView}
              expandedFolders={expandedFolders}
              selectedFolderId={selectedFolderId}
              onToggleFolder={onToggleFolder}
              onSelectFolder={onSelectFolder}
              onSelectConnection={onSelectConnection}
              onContextMenu={onContextMenu}
              onMoveConnection={onMoveConnection}
              onMoveFolder={onMoveFolder}
              depth={depth + 1}
              currentFolderId={folder.id}
            />
          )}
        </div>
        );
      })}
      {(rootConns || []).map(conn => (
        <div
          key={conn.id}
          className="px-3 py-2 mx-2 rounded-md cursor-pointer flex items-center justify-between text-sm mb-0.5 hover:bg-muted"
          style={{ marginLeft: `${8 + depth * 16}px`, marginRight: '8px' }}
          onClick={() => onSelectConnection(conn.id)}
          onContextMenu={(e) => onContextMenu(e, conn.id, false)}
          draggable
          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'conn', id: conn.id })); }}
        >
          <div className="flex items-center gap-2">
            <Radio className={`w-3.5 h-3.5 shrink-0 ${connectionStatus[conn.id] === 'connected' ? 'text-emerald-500' : 'text-muted-foreground/40'}`} />
            <span className="truncate">{conn.name || `${conn.host}:${conn.port}`}</span>
          </div>
        </div>
      ))}
    </>
  );
}

// Tree renderer for saved messages with folder support
function SavedTreeRenderer({ allFolders, messages, expandedFolders, selectedFolderId, onToggleFolder, onSelectFolder, onSelectMessage, onContextMenu, onMoveMessage, onMoveFolder, depth, currentFolderId }: {
  allFolders: SavedMessageFolder[];
  messages: SavedMessage[];
  expandedFolders: Set<string>;
  selectedFolderId: string | null;
  onToggleFolder: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onSelectMessage?: (msg: SavedMessage) => void;
  onContextMenu?: (e: React.MouseEvent, id: string, isFolder: boolean) => void;
  onMoveMessage: (msgId: string, targetFolderId: string | null) => void;
  onMoveFolder: (folderId: string, targetFolderId: string | null) => void;
  depth: number;
  currentFolderId?: string | null;
}) {
  let folders: SavedMessageFolder[] = [];
  let rootMsgs: SavedMessage[] = [];

  if (!currentFolderId) {
    // Root level: show folders not nested inside any other folder, and messages not in any folder
    folders = allFolders.filter(f => !allFolders.some(pf => pf.children.includes(f.id)));
    const allFolderChildIds = allFolders.flatMap(f => f.children.filter(c => typeof c === 'string'));
    rootMsgs = messages.filter(m => !allFolderChildIds.includes(m.id));
  } else {
    // Inside a specific folder: show its direct child folders and direct child messages
    const parentFolder = allFolders.find(f => f.id === currentFolderId);
    if (parentFolder) {
      folders = parentFolder.children
        .filter(c => typeof c === 'string' && allFolders.some(f => f.id === c))
        .map(c => allFolders.find(f => f.id === c)!)
        .filter(Boolean);
      rootMsgs = messages.filter(m => parentFolder.children.includes(m.id));
    }
  }

  return (
    <>
      {folders.map(folder => {
        const isSelected = selectedFolderId === folder.id;
        return (
        <div key={folder.id}>
          <div
            data-folder-row="1"
            className={`px-2 py-2 mx-1 text-sm flex items-center gap-1.5 cursor-pointer rounded-md transition-colors ${isSelected ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20' : 'text-muted-foreground hover:bg-muted border border-transparent'}`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            onClick={() => onSelectFolder(folder.id)}
            onDoubleClick={() => onToggleFolder(folder.id)}
            onContextMenu={(e) => onContextMenu?.(e, folder.id, true)}
            draggable
            onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'sfolder', id: folder.id })); }}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); try { const d = JSON.parse(e.dataTransfer.getData('text/plain')); if (d.kind === 'msg') onMoveMessage(d.id, folder.id); else if (d.kind === 'sfolder') onMoveFolder(d.id, folder.id); } catch { /* ignore */ } }}
          >
            <ChevronRight className={`w-3.5 h-3.5 transition-transform shrink-0 ${expandedFolders.has(folder.id) ? 'rotate-90' : ''}`} onClick={(e) => { e.stopPropagation(); onToggleFolder(folder.id); }} />
            <Folder className={`w-4 h-4 shrink-0 ${isSelected ? 'text-amber-500 dark:text-amber-400' : 'text-amber-500/60 dark:text-amber-400/60'}`} />
            <span className="truncate font-medium">{folder.name}</span>
          </div>
          {expandedFolders.has(folder.id) && (
            <SavedTreeRenderer
              allFolders={allFolders}
              messages={messages}
              expandedFolders={expandedFolders}
              selectedFolderId={selectedFolderId}
              onToggleFolder={onToggleFolder}
              onSelectFolder={onSelectFolder}
              onSelectMessage={onSelectMessage}
              onContextMenu={onContextMenu}
              onMoveMessage={onMoveMessage}
              onMoveFolder={onMoveFolder}
              depth={depth + 1}
              currentFolderId={folder.id}
            />
          )}
        </div>
        );
      })}
      {(rootMsgs || []).map(msg => (
        <div
          key={msg.id}
          className="px-3 py-2 mx-2 rounded-md text-sm flex items-center gap-2 hover:bg-muted cursor-pointer mb-0.5"
          style={{ marginLeft: `${8 + depth * 16}px`, marginRight: '8px' }}
          onClick={() => onSelectMessage?.(msg)}
          onContextMenu={(e) => onContextMenu?.(e, msg.id, false)}
          draggable
          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'msg', id: msg.id })); }}
        >
          <FileText className="w-3.5 h-3.5 text-amber-500/60 dark:text-amber-400/60" />
          <span className="truncate">{msg.name}</span>
        </div>
      ))}
    </>
  );
}

// MQTT 空状态欢迎页：对齐 Redis WelcomePage 结构，teal 配色
function MqttWelcomePage() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center max-w-lg px-8">
        <div className="mb-8 flex justify-center">
          <div className="relative">
            <div className="absolute inset-0 bg-teal-500/20 blur-3xl rounded-full" />
            <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-teal-400 to-emerald-600 flex items-center justify-center shadow-lg shadow-teal-500/30">
              <Radio className="w-10 h-10 text-foreground" />
            </div>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-foreground mb-3">MQTT 消息管理</h1>
        <p className="text-muted-foreground mb-8 leading-relaxed">
          支持主题发布/订阅、QoS 分级、消息保存等功能。
          <br />
          请从左侧选择或新建一个 MQTT 连接开始使用。
        </p>
        <div className="mt-8 grid grid-cols-2 gap-4 text-left">
          <MqttFeatureCard title="发布 / 订阅" desc="主题过滤 + QoS 0/1/2" />
          <MqttFeatureCard title="消息保存" desc="常用 Payload 一键复用" />
          <MqttFeatureCard title="MQTT 5.0" desc="完整属性支持" />
          <MqttFeatureCard title="运行日志" desc="连接 / 收发实时追踪" />
        </div>
      </div>
    </div>
  );
}

function MqttFeatureCard({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="p-4 rounded-xl bg-card/50 border border-border/50">
      <div className="text-sm font-medium text-foreground mb-1">{title}</div>
      <div className="text-xs text-muted-foreground/60">{desc}</div>
    </div>
  );
}

function MqttToolInner() {
  const mqtt = useMqtt();
  const [view, setView] = useState<'connections' | 'savedMessages' | 'logs'>('connections');
  const [showConnDialog, setShowConnDialog] = useState(false);
  const [showFolderDialog, setShowFolderDialog] = useState(false);
  const [parentFolderId, setParentFolderId] = useState<string | null>(null);
  const [showSavedFolderDialog, setShowSavedFolderDialog] = useState(false);
  const [savedParentFolderId, setSavedParentFolderId] = useState<string | null>(null);
  const [showSubscribeDialog, setShowSubscribeDialog] = useState(false);
  const [showSaveMsgDialog, setShowSaveMsgDialog] = useState(false);
  const [showSavedMsgDialog, setShowSavedMsgDialog] = useState(false);
  const [showRefDialog, setShowRefDialog] = useState(false);
  const [editingConn, setEditingConn] = useState<MqttConnectionConfig | null>(null);
  const [savedEditingMsg, setSavedEditingMsg] = useState<SavedMessage | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; id: string; isFolder: boolean; parentId?: string } | null>(null);
  const [savedContextMenu, setSavedContextMenu] = useState<{ x: number; y: number; id: string; isFolder: boolean; parentId?: string } | null>(null);
  const [subContextMenu, setSubContextMenu] = useState<{ x: number; y: number; sub: Subscription } | null>(null);
  const [editingSub, setEditingSub] = useState<Subscription | null>(null);
  const [confirmClearTopic, setConfirmClearTopic] = useState<string | null>(null);
  const [showSavePublishDialog, setShowSavePublishDialog] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [expandedSavedFolders, setExpandedSavedFolders] = useState<Set<string>>(new Set());
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [selectedSavedFolderId, setSelectedSavedFolderId] = useState<string | null>(null);
  const [confirmDeleteMqtt, setConfirmDeleteMqtt] = useState<{type: 'connection' | 'folder' | 'savedMsg' | 'savedMsgFolder'; id: string; name: string} | null>(null);

  // 选中连接区域文件夹时，取消已保存消息区域的选中（互斥）
  const handleSelectFolder = (id: string) => {
    setSelectedFolderId(prev => prev === id ? null : id);
    setSelectedSavedFolderId(null);
  };
  const handleSelectSavedFolder = (id: string) => {
    setSelectedSavedFolderId(prev => prev === id ? null : id);
    setSelectedFolderId(null);
  };

  // 发送消息区域状态按连接独立保存：切换连接时各自保留自己的 topic/payload/定时等，
  // 避免 A 引用消息后切到 B，B 也显示同样内容。
  const connId = mqtt.currentConnectionId;
  interface PublishState {
    topic: string;
    payload: string;
    qos: 0 | 1 | 2;
    retain: boolean;
    encoding: string;
    showProperties: boolean;
    timerEnabled: boolean;
    timerInterval: number;
    timerRunning: boolean;
    refMsg: SavedMessage | null;
  }
  const DEFAULT_PUBLISH: PublishState = { topic: '', payload: '', qos: 0, retain: false, encoding: 'Plaintext', showProperties: false, timerEnabled: false, timerInterval: 5, timerRunning: false, refMsg: null };
  const [publishMap, setPublishMap] = useState<Record<string, PublishState>>({});
  const prevEncodingRef = useRef<Record<string, string>>({});

  const updatePub = useCallback((patch: Partial<PublishState>, id: string | null = connId) => {
    if (!id) return;
    setPublishMap(prev => ({ ...prev, [id]: { ...(prev[id] || DEFAULT_PUBLISH), ...patch } }));
  }, [connId]);

  // 连接被删除时清理其发送区状态，避免残留
  useEffect(() => {
    setPublishMap(prev => {
      const validIds = new Set(mqtt.connections.map(c => c.id));
      let changed = false;
      for (const k of Object.keys(prev)) if (!validIds.has(k)) { changed = true; break; }
      if (!changed) return prev;
      const next: Record<string, PublishState> = {};
      for (const k of Object.keys(prev)) if (validIds.has(k)) next[k] = prev[k];
      return next;
    });
  }, [mqtt.connections]);

  const pub = connId ? (publishMap[connId] || DEFAULT_PUBLISH) : DEFAULT_PUBLISH;
  const publishTopic = pub.topic;
  const publishPayload = pub.payload;
  const publishQos = pub.qos;
  const publishRetain = pub.retain;
  const publishEncoding = pub.encoding;
  const showProperties = pub.showProperties;
  const timerEnabled = pub.timerEnabled;
  const timerInterval = pub.timerInterval;
  const timerRunning = pub.timerRunning;
  const refMsg = pub.refMsg;
  const setPublishTopic = (v: string) => updatePub({ topic: v });
  const setPublishPayload = (v: string) => updatePub({ payload: v });
  const setPublishQos = (v: 0 | 1 | 2) => updatePub({ qos: v });
  const setPublishRetain = (v: boolean) => updatePub({ retain: v });
  const setPublishEncoding = (v: string) => updatePub({ encoding: v });
  const setShowProperties = (v: boolean) => updatePub({ showProperties: v });
  const setTimerEnabled = (v: boolean) => updatePub({ timerEnabled: v });
  const setTimerInterval = (v: number) => updatePub({ timerInterval: v });
  const setTimerRunning = (v: boolean) => updatePub({ timerRunning: v });
  const setRefMsg = (v: SavedMessage | null) => updatePub({ refMsg: v });
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const connStatus = connId ? (mqtt.connectionStatus[connId] || 'disconnected') : 'disconnected';
  const isConnected = connStatus === 'connected';
  const isReconnecting = connStatus === 'reconnecting';
  const currentSubs = connId ? (mqtt.subscriptions[connId] || []) : [];
  const currentReceived = connId ? (mqtt.receivedMessages[connId] || []) : [];
  const currentSent = connId ? (mqtt.sentMessages[connId] || []) : [];

  const addLog = (id: string, level: LogEntry['level'], message: string) => {
    mqtt.addLog(id, { time: new Date().toLocaleString(), level, message });
  };

  const encodePayload = (payload: string, encoding: string): string => {
    switch (encoding) {
      case 'Base64': try { return btoa(payload); } catch { return payload; }
      case 'Hex': try { return Array.from(new TextEncoder().encode(payload)).map(b => b.toString(16).padStart(2, '0')).join(''); } catch { return payload; }
      case 'JSON': try { return JSON.stringify(JSON.parse(payload), null, 2); } catch { return payload; }
      default: return payload;
    }
  };

  const decodePayload = (payload: string, encoding: string): string => {
    switch (encoding) {
      case 'Base64': try { return new TextDecoder().decode(Uint8Array.from(atob(payload), c => c.charCodeAt(0))); } catch { return payload; }
      case 'Hex': try {
        const bytes = new Uint8Array(payload.match(/.{1,2}/g)?.map(b => parseInt(b, 16)) || []);
        return new TextDecoder().decode(bytes);
      } catch { return payload; }
      case 'JSON': try { return JSON.stringify(JSON.parse(payload), null, 2); } catch { return payload; }
      default: return payload;
    }
  };

  // When encoding changes, convert the current payload from old encoding to new encoding
  useEffect(() => {
    if (!connId) return;
    const oldEnc = prevEncodingRef.current[connId];
    if (oldEnc !== publishEncoding && publishPayload) {
      const rawText = decodePayload(publishPayload, oldEnc);
      setPublishPayload(encodePayload(rawText, publishEncoding));
    }
    prevEncodingRef.current[connId] = publishEncoding;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishEncoding, connId]);

  const handlePublish = async () => {
    if (!connId || !publishTopic) return;
    const encodedPayload = encodePayload(publishPayload, publishEncoding);
    try {
      const res = await mqttApi.publish(connId, publishTopic, encodedPayload, publishQos, publishRetain);
      if (res.success) {
        mqtt.addSentMessage(connId, { topic: publishTopic, payload: encodedPayload, qos: publishQos, retain: publishRetain, time: new Date().toLocaleString(), encoding: publishEncoding });
        addLog(connId, 'info', `发布消息到: ${publishTopic}`);
      } else {
        toast.error(`发布失败: ${res.message}`);
        addLog(connId, 'error', `发布失败: ${publishTopic} - ${res.message}`);
      }
    } catch {
      toast.error('发布请求异常，请检查连接状态');
    }
  };

  // Timer for scheduled publishing
  useEffect(() => {
    if (timerRunning && timerEnabled && connId && publishTopic) {
      timerRef.current = setInterval(() => { handlePublish(); }, timerInterval * 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning, timerEnabled, timerInterval, connId, publishTopic, publishPayload, publishQos, publishRetain, publishEncoding]);

  // ===== 自动重连支持 =====
  // 监听器在 mount 时注册一次，闭包里读到的 connections/subscriptions 是初值，
  // 因此用 ref 始终持有最新值，供事件回调与重连调度读取。
  const connectionsRef = useRef<MqttConnectionConfig[]>(mqtt.connections);
  connectionsRef.current = mqtt.connections;
  const subscriptionsRef = useRef<Record<string, Subscription[]>>(mqtt.subscriptions);
  subscriptionsRef.current = mqtt.subscriptions;
  // 用户主动断开（含卸载/刷新）的连接 id，用于阻止对这些连接触发自动重连
  const manualDisconnectRef = useRef<Set<string>>(new Set());
  // 正在重连调度中的连接 id，防止重复调度
  const reconnectingRef = useRef<Set<string>>(new Set());
  // 活跃的重连定时器，组件卸载时清掉
  const reconnectTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // 把前端配置映射成后端 mqtt_connect 入参（与 handleConnect 保持一致）
  const buildBackendConfig = useCallback((cfg: MqttConnectionConfig) => ({
    id: cfg.id,
    name: cfg.name,
    host: cfg.host,
    port: cfg.port,
    protocol: cfg.protocol,
    clientId: cfg.clientId,
    username: cfg.username,
    password: cfg.password,
    keepAlive: cfg.keepalive,
    cleanSession: cfg.cleanStart,
    ssl: cfg.ssl,
    will: cfg.will,
  }), []);

  // 重连一次：成功则恢复订阅（Connected 事件会把状态置 connected），
  // 失败则按 reconnectPeriod 继续调度，直到成功或用户主动断开。
  const reconnectOnce = useCallback(async (cfg: MqttConnectionConfig) => {
    try {
      const res = await mqttApi.connect(buildBackendConfig(cfg));
      if (!res.success) {
        addLog(cfg.id, 'warn', `重连失败：${res.message}，${cfg.reconnectPeriod / 1000}s 后重试`);
        if (!manualDisconnectRef.current.has(cfg.id)) scheduleReconnect(cfg);
        else reconnectingRef.current.delete(cfg.id);
        return;
      }
      addLog(cfg.id, 'info', '重连成功，恢复订阅中...');
      const enabledSubs = (subscriptionsRef.current[cfg.id] || []).filter(s => s.enabled);
      for (const sub of enabledSubs) {
        const subRes = await mqttApi.subscribe(cfg.id, sub.topic, sub.qos);
        if (!subRes.success) addLog(cfg.id, 'error', `恢复订阅失败: ${sub.topic} - ${subRes.message}`);
      }
    } catch (err) {
      addLog(cfg.id, 'warn', `重连异常: ${err}，${cfg.reconnectPeriod / 1000}s 后重试`);
      if (!manualDisconnectRef.current.has(cfg.id)) scheduleReconnect(cfg);
      else reconnectingRef.current.delete(cfg.id);
    }
  }, [buildBackendConfig]);

  // 延迟 reconnectPeriod 后执行一次重连（同一 id 只保留一个定时器）
  const scheduleReconnect = useCallback((cfg: MqttConnectionConfig) => {
    if (manualDisconnectRef.current.has(cfg.id)) {
      reconnectingRef.current.delete(cfg.id);
      return;
    }
    const existing = reconnectTimersRef.current.get(cfg.id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      reconnectTimersRef.current.delete(cfg.id);
      if (manualDisconnectRef.current.has(cfg.id)) { reconnectingRef.current.delete(cfg.id); return; }
      void reconnectOnce(cfg);
    }, Math.max(1000, cfg.reconnectPeriod || 3000));
    reconnectTimersRef.current.set(cfg.id, timer);
  }, [reconnectOnce]);

  // 监听后端转发的 MQTT 事件（Tauri event），替代旧 SSE 通路。
  // 监听器必须全局唯一且不绑定到当前 connId——否则切换/新建连接时，
  // 旧监听器被卸载，其它已连接的消息与断开事件会被丢弃，表现为「只能同时连一个」。
  useEffect(() => {
    const unlisten = listen<MqttBackendEvent>('mqtt_event', (e) => {
      const ev = e.payload;
      const id = ev.connection_id;
      if (!id) return;
      switch (ev.type) {
        case 'Message':
          mqtt.addReceivedMessage(id, {
            topic: ev.topic || '',
            payload: ev.payload || '',
            qos: ev.qos || 0,
            retain: !!ev.retain,
            time: new Date().toLocaleString(),
            size: (ev.payload || '').length,
          });
          break;
        case 'Connected':
          reconnectingRef.current.delete(id);
          mqtt.setConnectionStatus(id, 'connected');
          break;
        case 'Disconnected':
        case 'Error': {
          // 用户主动断开：不重连
          if (manualDisconnectRef.current.has(id)) {
            manualDisconnectRef.current.delete(id);
            reconnectingRef.current.delete(id);
            const t = reconnectTimersRef.current.get(id); if (t) { clearTimeout(t); reconnectTimersRef.current.delete(id); }
            mqtt.setConnectionStatus(id, 'disconnected');
            break;
          }
          const cfg = connectionsRef.current.find(c => c.id === id);
          if (cfg?.autoReconnect && !reconnectingRef.current.has(id)) {
            reconnectingRef.current.add(id);
            mqtt.setConnectionStatus(id, 'reconnecting');
            addLog(id, 'warn', `连接断开，${(cfg.reconnectPeriod || 3000) / 1000}s 后自动重连...`);
            scheduleReconnect(cfg);
          } else if (!reconnectingRef.current.has(id)) {
            mqtt.setConnectionStatus(id, 'disconnected');
          }
          break;
        }
        default:
          break;
      }
    });
    return () => { unlisten.then(fn => fn()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 连接断开或重连中时，自动清除文件夹选中状态
  useEffect(() => {
    if (connId && connStatus !== 'connected') {
      setSelectedFolderId(null);
    }
  }, [connId, connStatus]);

  // Click outside to close menus
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      setContextMenu(null);
      setSubContextMenu(null);
      setSavedContextMenu(null);
      // 点击非文件夹区域时清除文件夹选中状态
      if (!(e.target as HTMLElement).closest('[data-folder-row]')) {
        setSelectedFolderId(null);
        setSelectedSavedFolderId(null);
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  // 页面关闭 / 刷新时断开所有活跃 MQTT 连接，防止服务端残留
  useEffect(() => {
    const handleBeforeUnload = () => {
      const connectedIds = mqtt.connections.filter(c => mqtt.connectionStatus[c.id] === 'connected' || mqtt.connectionStatus[c.id] === 'reconnecting').map(c => c.id);
      connectedIds.forEach(id => {
        manualDisconnectRef.current.add(id);
        try { mqttApi.disconnect(id); } catch { /* ignore */ }
      });
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mqtt.connections, mqtt.connectionStatus]);

  // 切换菜单（组件卸载）时断开所有活跃连接，取消重连定时器，防止后端残留与状态错位
  const disconnectAllRef = useRef<() => void>(() => {});
  useEffect(() => {
    disconnectAllRef.current = () => {
      mqtt.connections.filter(c => mqtt.connectionStatus[c.id] === 'connected' || mqtt.connectionStatus[c.id] === 'reconnecting').forEach(c => {
        manualDisconnectRef.current.add(c.id);
        const t = reconnectTimersRef.current.get(c.id); if (t) { clearTimeout(t); reconnectTimersRef.current.delete(c.id); }
        reconnectingRef.current.delete(c.id);
        try { mqttApi.disconnect(c.id); } catch { /* ignore */ }
        mqtt.setConnectionStatus(c.id, 'disconnected');
        mqtt.clearMessages(c.id);
      });
      // 兜底：清掉所有挂起的重连定时器
      reconnectTimersRef.current.forEach(t => clearTimeout(t));
      reconnectTimersRef.current.clear();
    };
  });
  useEffect(() => {
    return () => { disconnectAllRef.current(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnect = async (config: MqttConnectionConfig) => {
    try {
      addLog(config.id, 'info', `正在连接到 ${config.host}:${config.port}...`);
      const res = await mqttApi.connect({
        id: config.id,
        name: config.name,
        host: config.host,
        port: config.port,
        protocol: config.protocol,
        clientId: config.clientId,
        username: config.username,
        password: config.password,
        keepAlive: config.keepalive,
        cleanSession: config.cleanStart,
        ssl: config.ssl,
        will: config.will,
      });
      if (res.success) {
        mqtt.setConnectionStatus(config.id, 'connected');
        mqtt.setCurrentConnection(config.id);
        addLog(config.id, 'info', '连接成功');
        toast.success(`已连接到「${config.name}」`);

        // 重连后自动恢复已启用的订阅
        const enabledSubs = (mqtt.subscriptions[config.id] || []).filter(s => s.enabled);
        if (enabledSubs.length > 0) {
          addLog(config.id, 'info', `正在恢复 ${enabledSubs.length} 个订阅...`);
          for (const sub of enabledSubs) {
            const subRes = await mqttApi.subscribe(config.id, sub.topic, sub.qos);
            if (subRes.success) {
              addLog(config.id, 'info', `已恢复订阅: ${sub.topic} (QoS ${sub.qos})`);
            } else {
              addLog(config.id, 'error', `恢复订阅失败: ${sub.topic} - ${subRes.message}`);
            }
          }
        }
      } else {
        const reason = res.message || '未知原因';
        addLog(config.id, 'error', `连接失败: ${reason}`);
        toast.error(`连接失败：${reason}`);
      }
      return res;
    } catch (error) {
      addLog(config.id, 'error', `连接异常: ${error}`);
      toast.error(`连接异常：${String(error)}`);
      return { success: false, message: String(error) };
    }
  };

  const handleDisconnect = async (id?: string) => {
    const targetId = id || connId;
    if (!targetId) return;
    // 先标记主动断开，并取消可能挂起的重连定时器，
    // 这样后端随后发来的 Disconnected 事件不会触发自动重连
    manualDisconnectRef.current.add(targetId);
    const t = reconnectTimersRef.current.get(targetId); if (t) { clearTimeout(t); reconnectTimersRef.current.delete(targetId); }
    reconnectingRef.current.delete(targetId);
    await mqttApi.disconnect(targetId);
    mqtt.setConnectionStatus(targetId, 'disconnected');
    mqtt.clearMessages(targetId);
    addLog(targetId, 'info', '已断开连接');
    toast.success('已断开连接');
    if (targetId === connId) setTimerRunning(false);
    else updatePub({ timerRunning: false }, targetId);
    setSelectedFolderId(null);
    setSelectedSavedFolderId(null);
  };

  const handleSubscribe = async (topic: string, qos: 0 | 1 | 2, name?: string) => {
    if (!connId) return;
    try {
      const res = await mqttApi.subscribe(connId, topic, qos);
      if (res.success) {
        mqtt.addSubscription(connId, { id: generateId(), topic, name: name || topic, qos, enabled: true });
        addLog(connId, 'info', `订阅主题: ${topic} (QoS ${qos})`);
      } else {
        toast.error(`订阅失败: ${res.message}`);
        addLog(connId, 'error', `订阅失败: ${topic} - ${res.message}`);
      }
    } catch (err) {
      toast.error('订阅请求异常，请检查连接状态');
    }
  };

  const handleUnsubscribe = async (sub: Subscription) => {
    if (!connId) return;
    try {
      const res = await mqttApi.unsubscribe(connId, sub.topic);
      if (res.success) {
        mqtt.removeSubscription(connId, sub.id);
        addLog(connId, 'info', `取消订阅: ${sub.topic}`);
      } else {
        toast.error(`取消订阅失败: ${res.message}`);
      }
    } catch {
      toast.error('取消订阅请求异常');
    }
  };

  const handleToggleSubscription = async (sub: Subscription) => {
    if (!connId) return;
    if (sub.enabled) {
      // 停用：服务端取消订阅 + 本地标记
      await mqttApi.unsubscribe(connId, sub.topic);
      mqtt.updateSubscription(connId, sub.id, { enabled: false });
      addLog(connId, 'info', `暂停订阅: ${sub.topic}`);
    } else {
      // 启用：服务端重新订阅 + 本地标记
      const res = await mqttApi.subscribe(connId, sub.topic, sub.qos);
      if (res.success) {
        mqtt.updateSubscription(connId, sub.id, { enabled: true });
        addLog(connId, 'info', `恢复订阅: ${sub.topic} (QoS ${sub.qos})`);
      }
    }
  };

  const handleClearRetained = async (topic: string) => {
    if (!connId) return;
    const res = await mqttApi.clearRetained(connId, topic);
    if (res.success) {
      addLog(connId, 'info', `已清除保留消息: ${topic}`);
      toast.success(`主题「${topic}」保留消息已清除`);
    } else {
      addLog(connId, 'error', `清除保留消息失败: ${res.message}`);
      toast.error(`清除失败: ${res.message}`);
    }
  };

  const handleSaveMessage = () => {
    if (!publishTopic.trim()) { toast.error('请先输入 Topic'); return; }
    setShowSavePublishDialog(true);
  };

  const selectRefMsg = (msg: SavedMessage) => { setRefMsg(msg); setPublishTopic(msg.topic); setPublishPayload(msg.payload); setPublishQos(msg.qos); setShowRefDialog(false); };

  const toggleFolder = (id: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleContextMenu = (e: React.MouseEvent, id: string, isFolder: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, id, isFolder });
  };

  const handleSavedContextMenu = (e: React.MouseEvent, id: string, isFolder: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    setSavedContextMenu({ x: e.clientX, y: e.clientY, id, isFolder });
  };

  const handleSubContextMenu = (e: React.MouseEvent, sub: Subscription) => {
    e.preventDefault();
    e.stopPropagation();
    setSubContextMenu({ x: e.clientX, y: e.clientY, sub });
  };

  const getConnection = (id: string) => mqtt.connections.find(c => c.id === id);
  const getSavedMessage = (id: string) => mqtt.savedMessages.find(m => m.id === id);

  return (
    <div className="flex h-full">
      <div className="w-60 bg-card flex flex-col flex-shrink-0">
        {/* ===== 连接区域 ===== */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-3 pt-3 pb-2">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-teal-500" />
              <span className="text-sm font-semibold text-foreground tracking-wide">连接</span>
              <span className="text-[10px] text-muted-foreground ml-auto bg-muted px-1.5 py-0.5 rounded-full">{mqtt.connections.length}</span>
            </div>
          </div>
          <div
            className="flex-1 overflow-y-auto px-2 pb-1"
            onDragOver={(e) => { e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); try { const d = JSON.parse(e.dataTransfer.getData('text/plain')); if (d.kind === 'conn') mqtt.moveConnection(d.id, null); else if (d.kind === 'folder') mqtt.moveFolder(d.id, null); } catch { /* ignore */ } }}
          >
            <TreeRenderer
              allFolders={mqtt.folders}
              connections={mqtt.connections}
              connectionStatus={mqtt.connectionStatus}
              currentConnectionId={connId}
              currentView={view}
              expandedFolders={expandedFolders}
              selectedFolderId={selectedFolderId}
              onToggleFolder={toggleFolder}
              onSelectFolder={handleSelectFolder}
              onSelectConnection={(id) => { mqtt.setCurrentConnection(id); setView('connections'); setSelectedFolderId(null); setSelectedSavedFolderId(null); }}
              onContextMenu={(e, id, isFolder) => handleContextMenu(e, id, isFolder)}
              onMoveConnection={mqtt.moveConnection}
              onMoveFolder={mqtt.moveFolder}
              depth={0}
            />
            {mqtt.connections.length === 0 && mqtt.folders.length === 0 && (
              <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                <Radio className="w-8 h-8 mb-2 opacity-20" />
                <span className="text-xs">暂无连接</span>
                <span className="text-[10px] opacity-60">点击下方按钮添加</span>
              </div>
            )}
          </div>
          <div className="px-2 pb-2 flex gap-1.5">
            <button className="flex-1 px-2 py-1.5 text-xs rounded-md border border-dashed border-border text-muted-foreground hover:text-teal-500 hover:border-teal-500/50 hover:bg-teal-500/5 transition-colors flex items-center justify-center gap-1" onClick={() => { setEditingConn(null); setParentFolderId(selectedFolderId); setShowConnDialog(true); }}><Plus className="w-3 h-3" /> 连接{selectedFolderId ? '' : ''}</button>
            <button className="flex-1 px-2 py-1.5 text-xs rounded-md border border-dashed border-border text-muted-foreground hover:text-teal-500 hover:border-teal-500/50 hover:bg-teal-500/5 transition-colors flex items-center justify-center gap-1" onClick={() => { setParentFolderId(selectedFolderId); setShowFolderDialog(true); }}><FolderPlus className="w-3 h-3" /> 分组</button>
          </div>
        </div>

        {/* ===== 分隔线 ===== */}
        <div className="mx-3 border-t border-dashed border-border/60" />

        {/* ===== 已保存消息区域 ===== */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-3 pt-3 pb-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-500" />
              <span className="text-sm font-semibold text-foreground tracking-wide">已保存消息</span>
              <span className="text-[10px] text-muted-foreground ml-auto bg-muted px-1.5 py-0.5 rounded-full">{mqtt.savedMessages.length}</span>
            </div>
          </div>
          <div
            className="flex-1 overflow-y-auto px-2 pb-1"
            onDragOver={(e) => { e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); try { const d = JSON.parse(e.dataTransfer.getData('text/plain')); if (d.kind === 'msg') mqtt.moveSavedMessage(d.id, null); else if (d.kind === 'sfolder') mqtt.moveSavedMessageFolder(d.id, null); } catch { /* ignore */ } }}
          >
            <SavedTreeRenderer
              allFolders={mqtt.savedMessageFolders}
              messages={mqtt.savedMessages}
              expandedFolders={expandedSavedFolders}
              selectedFolderId={selectedSavedFolderId}
              onToggleFolder={(id) => setExpandedSavedFolders(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; })}
              onSelectFolder={handleSelectSavedFolder}
              onContextMenu={(e, id, isFolder) => handleSavedContextMenu(e, id, isFolder)}
              onMoveMessage={mqtt.moveSavedMessage}
              onMoveFolder={mqtt.moveSavedMessageFolder}
              depth={0}
            />
            {mqtt.savedMessages.length === 0 && mqtt.savedMessageFolders.length === 0 && (
              <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                <FileText className="w-8 h-8 mb-2 opacity-20" />
                <span className="text-xs">暂无保存消息</span>
                <span className="text-[10px] opacity-60">发送消息后可保存</span>
              </div>
            )}
          </div>
          <div className="px-2 pb-2 flex gap-1.5">
            <button className="flex-1 px-2 py-1.5 text-xs rounded-md border border-dashed border-border text-muted-foreground hover:text-amber-500 hover:border-amber-500/50 hover:bg-amber-500/5 transition-colors flex items-center justify-center gap-1" onClick={() => { setSavedParentFolderId(selectedSavedFolderId); setShowSaveMsgDialog(true); }}><Send className="w-3 h-3" /> 消息{selectedSavedFolderId ? '' : ''}</button>
            <button className="flex-1 px-2 py-1.5 text-xs rounded-md border border-dashed border-border text-muted-foreground hover:text-amber-500 hover:border-amber-500/50 hover:bg-amber-500/5 transition-colors flex items-center justify-center gap-1" onClick={() => { setSavedParentFolderId(selectedSavedFolderId); setShowSavedFolderDialog(true); }}><FolderPlus className="w-3 h-3" /> 分组</button>
          </div>
        </div>

        {/* ===== 分隔线 ===== */}
        <div className="mx-3 border-t border-dashed border-border/60" />

        {/* ===== 运行日志入口 ===== */}
        <div className="px-2 py-2">
          <button
            className={`w-full px-3 py-2 rounded-lg text-sm flex items-center gap-2 transition-colors ${view === 'logs' ? 'bg-teal-500/10 text-teal-600 dark:text-teal-400' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
            onClick={() => setView('logs')}
          >
            <Settings className="w-4 h-4" />
            <span className="font-medium">运行日志</span>
            <ChevronRight className={`w-3.5 h-3.5 ml-auto transition-transform ${view === 'logs' ? 'text-teal-500' : 'opacity-40'}`} />
          </button>
        </div>
      </div>
      <div className="flex-1 flex flex-col overflow-hidden">
        {view === 'logs' ? (<LogsView logs={connId ? (mqtt.logs[connId] || []) : []} onClear={() => connId && mqtt.clearLogs(connId)} />) : connId ? (<ConnectionView connId={connId} connName={mqtt.connections.find(c => c.id === connId)?.name || mqtt.connections.find(c => c.id === connId)?.host || ''} clientId={mqtt.connections.find(c => c.id === connId)?.clientId || ''} isConnected={isConnected} isReconnecting={isReconnecting} subscriptions={currentSubs} receivedMessages={currentReceived} sentMessages={currentSent} onDisconnect={handleDisconnect} onConnect={() => { const conn = mqtt.connections.find(c => c.id === connId); if (conn) handleConnect(conn); }} onEdit={() => { setEditingConn(mqtt.connections.find(c => c.id === connId) || null); setShowConnDialog(true); }} onSubscribe={() => setShowSubscribeDialog(true)} onUnsubscribe={handleUnsubscribe} onToggleSubscription={handleToggleSubscription} onSubContextMenu={handleSubContextMenu} onClearReceived={() => connId && mqtt.clearReceivedMessages(connId)} onClearSent={() => connId && mqtt.clearSentMessages(connId)} publishTopic={publishTopic} setPublishTopic={setPublishTopic} publishPayload={publishPayload} setPublishPayload={setPublishPayload} publishQos={publishQos} setPublishQos={setPublishQos} publishRetain={publishRetain} setPublishRetain={setPublishRetain} publishEncoding={publishEncoding} setPublishEncoding={setPublishEncoding} showProperties={showProperties} setShowProperties={setShowProperties} timerEnabled={timerEnabled} setTimerEnabled={setTimerEnabled} timerInterval={timerInterval} setTimerInterval={setTimerInterval} timerRunning={timerRunning} setTimerRunning={setTimerRunning} onPublish={handlePublish} onSaveMessage={handleSaveMessage} onConfirmClearRetained={(topic) => setConfirmClearTopic(topic)} onClearRetained={handleClearRetained} refMsg={refMsg} setRefMsg={setRefMsg} onShowRefDialog={() => setShowRefDialog(true)} />) : (<MqttWelcomePage />)}
      </div>
      {/* Context menu for connections */}
      {contextMenu && (
        <div className="fixed bg-card border border-border rounded-lg shadow-lg z-50 min-w-[140px] py-1" style={{ left: contextMenu.x, top: contextMenu.y }} onClick={e => e.stopPropagation()}>
          {contextMenu.isFolder ? (
            <>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { setEditingConn(null); setParentFolderId(contextMenu.id); setShowConnDialog(true); setContextMenu(null); }}><Radio className="w-4 h-4" /> 新建连接</button>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { setParentFolderId(contextMenu.id); setShowFolderDialog(true); setContextMenu(null); }}><FolderPlus className="w-4 h-4" /> 新建子分组</button>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted text-destructive" onClick={() => { const folder = mqtt.folders.find(f => f.id === contextMenu.id); setConfirmDeleteMqtt({ type: 'folder', id: contextMenu.id, name: folder?.name || '' }); setContextMenu(null); }}><Trash2 className="w-4 h-4" /> 删除分组</button>
            </>
          ) : (
            <>
              <button className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${mqtt.connectionStatus[contextMenu.id] === 'connected' ? 'text-muted-foreground/50 cursor-not-allowed' : 'hover:bg-muted'}`} onClick={() => { if (mqtt.connectionStatus[contextMenu.id] !== 'connected') { setEditingConn(mqtt.connections.find(c => c.id === contextMenu.id) || null); setShowConnDialog(true); setContextMenu(null); } }}><Edit className="w-4 h-4" /> 编辑</button>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted text-destructive" onClick={() => { const conn = mqtt.connections.find(c => c.id === contextMenu.id); setConfirmDeleteMqtt({ type: 'connection', id: contextMenu.id, name: conn?.name || `${conn?.host}:${conn?.port}` }); setContextMenu(null); }}><Trash2 className="w-4 h-4" /> 删除</button>
              {mqtt.connectionStatus[contextMenu.id] === 'connected' ? (
                <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted text-orange-500" onClick={() => { handleDisconnect(contextMenu.id); setContextMenu(null); }}><Unplug className="w-4 h-4" /> 断开</button>
              ) : (
                <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted text-emerald-500" onClick={() => { const conn = mqtt.connections.find(c => c.id === contextMenu.id); if (conn) handleConnect(conn); setContextMenu(null); }}><Plug className="w-4 h-4" /> 连接</button>
              )}
            </>
          )}
        </div>
      )}
      {/* Context menu for saved messages */}
      {savedContextMenu && (
        <div className="fixed bg-card border border-border rounded-lg shadow-lg z-50 min-w-[140px] py-1" style={{ left: savedContextMenu.x, top: savedContextMenu.y }} onClick={e => e.stopPropagation()}>
          {savedContextMenu.isFolder ? (
            <>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { setSavedEditingMsg(null); setSavedParentFolderId(savedContextMenu.id); setShowSavedMsgDialog(true); setSavedContextMenu(null); }}><FileText className="w-4 h-4" /> 新建消息</button>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { setSavedParentFolderId(savedContextMenu.id); setShowSavedFolderDialog(true); setSavedContextMenu(null); }}><FolderPlus className="w-4 h-4" /> 新建子分组</button>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted text-destructive" onClick={() => { const folder = mqtt.savedMessageFolders.find(f => f.id === savedContextMenu.id); setConfirmDeleteMqtt({ type: 'savedMsgFolder', id: savedContextMenu.id, name: folder?.name || '' }); setSavedContextMenu(null); }}><Trash2 className="w-4 h-4" /> 删除分组</button>
            </>
          ) : (
            <>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { setSavedEditingMsg(mqtt.savedMessages.find(m => m.id === savedContextMenu.id) || null); setShowSavedMsgDialog(true); setSavedContextMenu(null); }}><Edit className="w-4 h-4" /> 编辑</button>
              <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted text-destructive" onClick={() => { const msg = mqtt.savedMessages.find(m => m.id === savedContextMenu.id); setConfirmDeleteMqtt({ type: 'savedMsg', id: savedContextMenu.id, name: msg?.name || '' }); setSavedContextMenu(null); }}><Trash2 className="w-4 h-4" /> 删除</button>
            </>
          )}
        </div>
      )}
      {/* Context menu for subscriptions */}
      {subContextMenu && (
        <div className="fixed bg-card border border-border rounded-lg shadow-lg z-50 min-w-[120px] py-1" style={{ left: subContextMenu.x, top: subContextMenu.y }} onClick={e => e.stopPropagation()}>
          <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { setEditingSub(subContextMenu.sub); setSubContextMenu(null); }}><Edit className="w-4 h-4" /> 编辑</button>
          <button className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-muted" onClick={() => { handleToggleSubscription(subContextMenu.sub); setSubContextMenu(null); }}>{subContextMenu.sub.enabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />} {subContextMenu.sub.enabled ? '停用' : '启用'}</button>
        </div>
      )}
      {showConnDialog && (<ConnectionDialog config={editingConn} onClose={() => { setShowConnDialog(false); setEditingConn(null); setParentFolderId(null); }} onSave={async (config) => { if (editingConn) mqtt.updateConnection(config); else mqtt.addConnection(config, parentFolderId || undefined); setShowConnDialog(false); setEditingConn(null); setParentFolderId(null); const result = await handleConnect(config); if (result.success) { mqtt.setCurrentConnection(config.id); setView('connections'); } }} />)}
      {showFolderDialog && (<FolderDialog onClose={() => { setShowFolderDialog(false); setParentFolderId(null); }} onCreate={(name) => { mqtt.addFolder(name, parentFolderId || undefined); setShowFolderDialog(false); setParentFolderId(null); }} />)}
      {showSavedFolderDialog && (<FolderDialog onClose={() => { setShowSavedFolderDialog(false); setSavedParentFolderId(null); }} onCreate={(name) => { mqtt.addSavedMessageFolder(name, savedParentFolderId || undefined); setShowSavedFolderDialog(false); setSavedParentFolderId(null); }} />)}
      {showSavedMsgDialog && (<SaveMsgDialog message={savedEditingMsg} folders={mqtt.savedMessageFolders} defaultFolderId={savedParentFolderId} onClose={() => { setShowSavedMsgDialog(false); setSavedEditingMsg(null); setSavedParentFolderId(null); }} onSave={(msg) => { if (savedEditingMsg) mqtt.updateSavedMessage(msg); else mqtt.addSavedMessage(msg); setShowSavedMsgDialog(false); setSavedEditingMsg(null); setSavedParentFolderId(null); }} />)}
      {showSubscribeDialog && (<SubscribeDialog onClose={() => setShowSubscribeDialog(false)} onSubscribe={async (topic, qos, name) => { await handleSubscribe(topic, qos, name); setShowSubscribeDialog(false); }} />)}
      {editingSub && (<SubscribeDialog editSub={editingSub} onClose={() => setEditingSub(null)} onSubscribe={async (topic, qos, name) => { if (connId) { const topicChanged = topic !== editingSub.topic; const qosChanged = qos !== editingSub.qos; const needBackend = editingSub.enabled && isConnected && (topicChanged || qosChanged); let ok = true; if (needBackend) { if (topicChanged) { await mqttApi.unsubscribe(connId, editingSub.topic); } const res = await mqttApi.subscribe(connId, topic, qos); ok = res.success; if (!ok) { toast.error(`订阅失败: ${res.message}`); addLog(connId, 'error', `更新订阅失败: ${topic} - ${res.message}`); } } if (ok) { mqtt.updateSubscription(connId, editingSub.id, { topic, qos, name: name || topic }); addLog(connId, 'info', `更新订阅: ${topic} (QoS ${qos})`); } } setEditingSub(null); }} />)}
      {showSaveMsgDialog && (<SaveMsgDialog folders={mqtt.savedMessageFolders} defaultFolderId={savedParentFolderId} onClose={() => { setShowSaveMsgDialog(false); setSavedParentFolderId(null); }} onSave={(msg) => { mqtt.addSavedMessage(msg); setShowSaveMsgDialog(false); setSavedParentFolderId(null); }} />)}
      {showRefDialog && (<RefMsgDialog messages={mqtt.savedMessages} folders={mqtt.savedMessageFolders} onClose={() => setShowRefDialog(false)} onSelect={selectRefMsg} />)}
      {/* 清除保留消息确认弹窗 */}
      <AlertDialog open={!!confirmClearTopic} onOpenChange={(open: boolean) => { if (!open) setConfirmClearTopic(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清除保留消息</AlertDialogTitle>
            <AlertDialogDescription>确认清除主题「{confirmClearTopic}」的保留消息？此操作将向 broker 发送一条空 retain 消息以覆盖原有内容。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmClearTopic(null)}>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmClearTopic) handleClearRetained(confirmClearTopic); setConfirmClearTopic(null); }} className="bg-red-500 hover:bg-red-600">确认清除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* 保存当前发送消息到已保存列表 */}
      {showSavePublishDialog && (<SaveMsgDialog message={{ id: '', name: publishTopic, topic: publishTopic, payload: publishPayload, qos: publishQos }} folders={mqtt.savedMessageFolders} defaultFolderId={selectedSavedFolderId} onClose={() => setShowSavePublishDialog(false)} onSave={(msg) => { mqtt.addSavedMessage(msg); addLog(connId || '', 'info', `消息已保存: ${msg.name}`); toast.success(`消息「${msg.name}」已保存`); setShowSavePublishDialog(false); }} />)}
      {/* 删除确认弹窗 */}
      {confirmDeleteMqtt && (
        <AlertDialog open onOpenChange={(open: boolean) => { if (!open) setConfirmDeleteMqtt(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirmDeleteMqtt.type === 'connection' ? '删除连接' :
                 confirmDeleteMqtt.type === 'folder' ? '删除文件夹' :
                 confirmDeleteMqtt.type === 'savedMsg' ? '删除消息' : '删除文件夹'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                确定删除「{confirmDeleteMqtt.name}」吗？此操作不可撤销。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  switch (confirmDeleteMqtt.type) {
                    case 'connection': mqtt.removeConnection(confirmDeleteMqtt.id); toast.success(`连接「${confirmDeleteMqtt.name}」已删除`); break;
                    case 'folder': mqtt.removeFolder(confirmDeleteMqtt.id); toast.success(`文件夹「${confirmDeleteMqtt.name}」已删除`); break;
                    case 'savedMsg': mqtt.removeSavedMessage(confirmDeleteMqtt.id); toast.success(`消息「${confirmDeleteMqtt.name}」已删除`); break;
                    case 'savedMsgFolder': mqtt.removeSavedMessageFolder(confirmDeleteMqtt.id); toast.success(`文件夹「${confirmDeleteMqtt.name}」已删除`); break;
                  }
                  setConfirmDeleteMqtt(null);
                }}
                className="bg-red-500 hover:bg-red-600 text-white"
              >
                确认删除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

export function MqttTool() { return <MqttToolInner />; }

interface ConnectionViewProps { connId: string; connName: string; clientId: string; isConnected: boolean; isReconnecting?: boolean; subscriptions: Subscription[]; receivedMessages: ReceivedMessage[]; sentMessages: SentMessage[]; onDisconnect: () => void; onConnect: () => void; onEdit: () => void; onSubscribe: () => void; onUnsubscribe: (sub: Subscription) => void; onToggleSubscription: (sub: Subscription) => void; onSubContextMenu: (e: React.MouseEvent, sub: Subscription) => void; onClearReceived: () => void; onClearSent: () => void; publishTopic: string; setPublishTopic: (v: string) => void; publishPayload: string; setPublishPayload: (v: string) => void; publishQos: 0 | 1 | 2; setPublishQos: (v: 0 | 1 | 2) => void; publishRetain: boolean; setPublishRetain: (v: boolean) => void; publishEncoding: string; setPublishEncoding: (v: string) => void; showProperties: boolean; setShowProperties: (v: boolean) => void; timerEnabled: boolean; setTimerEnabled: (v: boolean) => void; timerInterval: number; setTimerInterval: (v: number) => void; timerRunning: boolean; setTimerRunning: (v: boolean) => void; onPublish: () => void; onSaveMessage: () => void; onConfirmClearRetained: (topic: string) => void; onClearRetained: (topic: string) => void; refMsg: SavedMessage | null; setRefMsg: (v: SavedMessage | null) => void; onShowRefDialog: () => void; }

function ConnectionView(props: ConnectionViewProps) {
  const { connId: _connId, connName, clientId, isConnected, isReconnecting, subscriptions, receivedMessages, sentMessages, onDisconnect, onConnect, onEdit, onSubscribe, onUnsubscribe, onToggleSubscription, onSubContextMenu, onClearReceived, onClearSent, publishTopic, setPublishTopic, publishPayload, setPublishPayload, publishQos, setPublishQos, publishRetain, setPublishRetain, publishEncoding, setPublishEncoding, showProperties, setShowProperties, timerEnabled, setTimerEnabled, timerInterval, setTimerInterval, timerRunning, setTimerRunning, onPublish, onSaveMessage, onConfirmClearRetained, onClearRetained, refMsg, setRefMsg, onShowRefDialog } = props;
  const [viewMsg, setViewMsg] = useState<{ topic: string; payload: string; qos: number; retain: boolean; time: string; size: number; dir: 'received' | 'sent' } | null>(null);
  const [viewFormatted, setViewFormatted] = useState(false);
  const openMsg = (msg: { topic: string; payload: string; qos: number; retain: boolean; time: string; size?: number }, dir: 'received' | 'sent') => {
    setViewMsg({ topic: msg.topic, payload: msg.payload, qos: msg.qos, retain: msg.retain, time: msg.time, size: msg.size ?? msg.payload.length, dir });
    setViewFormatted(false);
  };
  // 新消息到达自动滚到底部
  const receivedScrollRef = useRef<HTMLDivElement>(null);
  const sentScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = receivedScrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [receivedMessages.length]);
  useEffect(() => { const el = sentScrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [sentMessages.length]);
  return (<>
    <div className="px-5 py-2.5 bg-card flex items-center justify-between">
      <div className="flex items-center gap-3"><span className="font-semibold text-base">{connName}</span><span className={`flex items-center gap-1.5 text-xs ${isConnected ? 'text-emerald-500' : isReconnecting ? 'text-amber-500' : 'text-muted-foreground'}`}><span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : isReconnecting ? 'bg-amber-500 animate-pulse' : 'bg-muted-foreground/40'}`} />{isConnected ? '已连接' : isReconnecting ? '正在重新连接...' : '未连接'}</span></div>
      <div className="flex gap-2">
        <button className="px-3 py-1.5 text-xs rounded-md border border-border hover:border-teal-500 hover:text-teal-500 transition-colors flex items-center gap-1.5" onClick={() => { navigator.clipboard.writeText(clientId); toast.success('Client ID 已复制'); }} title={clientId}><Copy className="w-3 h-3" />Client ID</button>
        <button className={`px-3 py-1.5 text-xs rounded-md border transition-colors ${isConnected ? 'border-muted text-muted-foreground/50 cursor-not-allowed' : 'border-border hover:border-teal-500 hover:text-teal-500'}`} onClick={() => !isConnected && onEdit()} disabled={isConnected}>编辑</button>
        {isConnected ? (
          <button className="px-3 py-1.5 text-xs rounded-md border border-red-200 text-red-500 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/20 transition-colors" onClick={() => onDisconnect()}>断开</button>
        ) : (
          <button className="px-3 py-1.5 text-xs rounded-md border border-emerald-200 text-emerald-500 hover:bg-emerald-50 dark:border-emerald-900/50 dark:hover:bg-emerald-950/20 transition-colors" onClick={() => onConnect()}>连接</button>
        )}
      </div>
    </div>
    <div className="flex-1 overflow-y-auto px-3 pt-3 pb-3 flex flex-col gap-3">
      <div className="bg-card border border-border rounded-xl flex flex-col flex-1 min-h-[300px] overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between"><span className="text-sm font-semibold text-foreground">消息记录</span><span className="text-xs text-muted-foreground">{receivedMessages.length + sentMessages.length} 条消息</span></div>
        <div className="grid grid-cols-2 flex-1 min-h-0">
          <div className="border-r border-border flex flex-col overflow-hidden">
            <div className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/20 border-b border-border/50 flex items-center justify-between"><span>接收消息 ({receivedMessages.length})</span>{receivedMessages.length > 0 && (<button className="text-[10px] text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors" onClick={onClearReceived}><Trash2 className="w-3 h-3" /> 清空</button>)}</div>
            <div ref={receivedScrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
              {receivedMessages.map((msg, i) => { const isLatest = i === receivedMessages.length - 1; return (<div key={i} className={`border border-border rounded-lg overflow-hidden ${isLatest ? 'mqtt-msg-flash-received ring-2 ring-teal-400/60' : ''}`}><div className="px-3 py-1.5 bg-teal-50 dark:bg-teal-950/20 border-b border-border flex justify-between text-xs"><span className="font-mono font-medium text-foreground flex items-center gap-1.5">{msg.topic}{isLatest && <span className="text-[9px] px-1 py-0.5 rounded bg-teal-500 text-white">最新</span>}</span><div className="flex gap-2 items-center text-muted-foreground"><span>QoS {msg.qos}</span><span>{msg.size}B</span><span>{msg.time.split(' ')[1]}</span><button className="hover:text-teal-500 transition-colors" title="放大查看" onClick={() => openMsg(msg, 'received')}><Maximize2 className="w-3 h-3" /></button><button className="hover:text-teal-500 transition-colors" title="复制消息" onClick={() => { navigator.clipboard.writeText(msg.payload); toast.success('已复制消息内容'); }}><Copy className="w-3 h-3" /></button></div></div><div className="px-3 py-2 font-mono text-xs whitespace-pre-wrap max-h-[100px] overflow-y-auto text-foreground">{msg.payload}</div><div className="px-3 py-1 bg-muted/20 border-t border-border text-[10px] text-muted-foreground">Retained: {msg.retain ? 'Yes' : 'No'}</div></div>); })}
              {receivedMessages.length === 0 && (<div className="text-center text-xs text-muted-foreground py-8">暂无接收消息</div>)}
            </div>
          </div>
          <div className="flex flex-col overflow-hidden">
            <div className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/20 border-b border-border/50 flex items-center justify-between"><span>发送消息 ({sentMessages.length})</span>{sentMessages.length > 0 && (<button className="text-[10px] text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors" onClick={onClearSent}><Trash2 className="w-3 h-3" /> 清空</button>)}</div>
            <div ref={sentScrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
              {sentMessages.map((msg, i) => { const isLatest = i === sentMessages.length - 1; return (<div key={i} className={`border border-border rounded-lg overflow-hidden ${isLatest ? 'mqtt-msg-flash-sent ring-2 ring-blue-400/60' : ''}`}><div className="px-3 py-1.5 bg-blue-50 dark:bg-blue-950/20 border-b border-border flex justify-between text-xs"><span className="font-mono font-medium text-foreground flex items-center gap-1.5">{msg.topic}{isLatest && <span className="text-[9px] px-1 py-0.5 rounded bg-blue-500 text-white">最新</span>}</span><div className="flex gap-2 items-center text-muted-foreground"><span>QoS {msg.qos}</span><span>{msg.time.split(' ')[1]}</span><button className="hover:text-teal-500 transition-colors" title="放大查看" onClick={() => openMsg(msg, 'sent')}><Maximize2 className="w-3 h-3" /></button><button className="hover:text-teal-500 transition-colors" title="复制消息" onClick={() => { navigator.clipboard.writeText(msg.payload); toast.success('已复制消息内容'); }}><Copy className="w-3 h-3" /></button></div></div><div className="px-3 py-2 font-mono text-xs whitespace-pre-wrap max-h-[100px] overflow-y-auto text-foreground">{msg.payload}</div><div className="px-3 py-1 bg-muted/20 border-t border-border text-[10px] text-muted-foreground">Retained: {msg.retain ? 'Yes' : 'No'}</div></div>); })}
              {sentMessages.length === 0 && (<div className="text-center text-xs text-muted-foreground py-8">暂无发送消息</div>)}
            </div>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-[2fr_3fr] gap-3 min-h-[280px]">
        <div className="bg-card border border-border rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between"><div className="flex items-center gap-2"><span className="text-sm font-semibold text-foreground">订阅列表</span><span className="text-xs text-muted-foreground">({subscriptions.filter(s => s.enabled).length}/{subscriptions.length})</span></div><button className="px-3 py-1.5 text-xs rounded-md border border-dashed border-teal-500 text-teal-500 hover:bg-teal-500/5 transition-colors" onClick={onSubscribe}>+ 订阅</button></div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {subscriptions.map(sub => (<div key={sub.id} className={`flex items-center justify-between px-3 py-2 border rounded-lg transition-colors ${sub.enabled ? 'bg-muted/30 border-border hover:border-teal-500/30' : 'bg-muted/50 border-dashed border-muted-foreground/30 opacity-60'}`} onContextMenu={(e) => onSubContextMenu(e, sub)}><div className="flex items-center gap-2"><span className="font-mono text-xs text-foreground">{sub.topic}</span>{sub.name !== sub.topic && <span className="text-[10px] text-muted-foreground">({sub.name})</span>}</div><div className="flex items-center gap-2"><span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${sub.qos === 0 ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' : sub.qos === 1 ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' : 'bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-400'}`}>QoS {sub.qos}</span>{!sub.enabled && <Pause className="w-3 h-3 text-muted-foreground" />}<button className="text-muted-foreground hover:text-destructive text-sm" onClick={() => onUnsubscribe(sub)}>x</button></div></div>))}
            {subscriptions.length === 0 && (<div className="text-center text-xs text-muted-foreground py-6">暂无订阅</div>)}
          </div>
        </div>
        <div className="bg-card border border-border rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between"><span className="text-sm font-semibold text-foreground">发送消息</span><button className="px-2.5 py-1 text-xs rounded-md bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 hover:bg-teal-500/15 transition-colors flex items-center gap-1" onClick={onShowRefDialog}><Paperclip className="w-3 h-3" /> 引用</button></div>
          <div className="flex-1 p-4 space-y-3 overflow-y-auto">
            {refMsg && (<div className="flex items-center gap-2 px-3 py-2 bg-teal-50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800 rounded-md text-xs text-teal-600 dark:text-teal-400"><Paperclip className="w-3 h-3" /><span className="font-medium">{refMsg.name}</span><button className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => setRefMsg(null)}>x</button></div>)}
            <div className="grid grid-cols-[3fr_1fr_1fr] gap-3">
              <div><label className="text-[11px] text-muted-foreground mb-1 block">Topic</label><input className="w-full px-2.5 py-1.5 border border-border rounded-md text-xs bg-background text-foreground" value={publishTopic} onChange={e => setPublishTopic(e.target.value)} placeholder="topic/name" /></div>
              <div><label className="text-[11px] text-muted-foreground mb-1 block">QoS</label><Select value={String(publishQos)} onValueChange={v => setPublishQos(Number(v) as 0 | 1 | 2)}><SelectTrigger className="w-full h-8 text-xs"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="0">0 - 最多一次</SelectItem><SelectItem value="1">1 - 至少一次</SelectItem><SelectItem value="2">2 - 仅一次</SelectItem></SelectContent></Select></div>
              <div><label className="text-[11px] text-muted-foreground mb-1 block">编码</label><Select value={publishEncoding} onValueChange={setPublishEncoding}><SelectTrigger className="w-full h-8 text-xs"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="Plaintext">Plaintext</SelectItem><SelectItem value="JSON">JSON</SelectItem><SelectItem value="Base64">Base64</SelectItem><SelectItem value="Hex">Hex</SelectItem><SelectItem value="CBOR">CBOR</SelectItem><SelectItem value="MsgPack">MsgPack</SelectItem></SelectContent></Select></div>
            </div>
            <div><div className="flex items-center justify-between mb-1"><label className="text-[11px] text-muted-foreground">消息内容</label><button className="text-muted-foreground hover:text-teal-500 flex items-center gap-1 text-[11px] transition-colors" title="放大查看 / JSON 格式化" onClick={() => openMsg({ topic: publishTopic, payload: publishPayload, qos: publishQos, retain: publishRetain, time: new Date().toLocaleString() }, 'sent')}><Maximize2 className="w-3 h-3" /> 放大</button></div><textarea className="w-full px-2.5 py-2 border border-border rounded-md text-xs font-mono bg-background text-foreground min-h-[70px] resize-none" value={publishPayload} onChange={e => setPublishPayload(e.target.value)} placeholder='{"key": "value"}' /></div>
            <div className="flex items-center gap-4 text-xs">
              <StyledCheckbox checked={publishRetain} onChange={setPublishRetain} label="Retain" />
              <button className="text-teal-500 flex items-center gap-1 hover:underline cursor-pointer" onClick={() => setShowProperties(!showProperties)}>{showProperties ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />} MQTT 5.0 Properties</button>
              <div className="ml-auto flex items-center gap-2">
                <StyledCheckbox checked={timerEnabled} onChange={setTimerEnabled} label="定时" />
                {timerEnabled && (<><input type="number" className="w-14 px-2 py-1 border border-border rounded text-xs bg-background text-foreground" value={timerInterval} onChange={e => setTimerInterval(Number(e.target.value))} min={1} /><span className="text-muted-foreground">秒</span><button className={`p-1 rounded cursor-pointer ${timerRunning ? 'text-red-500' : 'text-teal-500'}`} onClick={() => setTimerRunning(!timerRunning)}>{timerRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}</button></>)}
              </div>
            </div>
            {showProperties && (<div className="bg-muted/30 border border-border rounded-lg p-3 space-y-2"><div className="grid grid-cols-2 gap-2"><div><label className="text-[10px] text-muted-foreground">用户属性 Key</label><input className="w-full px-2 py-1 border border-border rounded text-[11px] bg-background text-foreground" placeholder="key" /></div><div><label className="text-[10px] text-muted-foreground">Value</label><input className="w-full px-2 py-1 border border-border rounded text-[11px] bg-background text-foreground" placeholder="value" /></div></div><div className="grid grid-cols-2 gap-2"><div><label className="text-[10px] text-muted-foreground">内容类型</label><input className="w-full px-2 py-1 border border-border rounded text-[11px] bg-background text-foreground" placeholder="application/json" /></div><div><label className="text-[10px] text-muted-foreground">消息过期时间（秒）</label><input type="number" className="w-full px-2 py-1 border border-border rounded text-[11px] bg-background text-foreground" placeholder="3600" /></div></div></div>)}
            <div className="flex gap-2 pt-1"><button className="px-4 py-2 text-xs rounded-md bg-teal-500 text-white hover:bg-teal-600 transition-colors flex items-center gap-1.5" onClick={onPublish}><Send className="w-3 h-3" /> 发送</button><button className="px-4 py-2 text-xs rounded-md border border-border text-foreground hover:bg-muted transition-colors" onClick={onSaveMessage}>保存</button><button className="px-4 py-2 text-xs rounded-md border border-red-200 text-red-500 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/20 transition-colors flex items-center gap-1.5" onClick={() => { if (publishTopic) onConfirmClearRetained(publishTopic); }}><RotateCcw className="w-3 h-3" /> 清除保留消息</button></div>
          </div>
        </div>
      </div>
    </div>
    {viewMsg && (() => { const fmt = formatPayload(viewMsg.payload); return (
      <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={() => setViewMsg(null)}>
        <div className="bg-card border border-border rounded-xl w-[720px] max-w-[92vw] h-[80vh] flex flex-col shadow-xl" onClick={e => e.stopPropagation()}>
          <div className="px-5 py-3 border-b border-border flex justify-between items-center">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-base">消息详情</h3>
              <span className={`text-[10px] px-1.5 py-0.5 rounded ${viewMsg.dir === 'received' ? 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'}`}>{viewMsg.dir === 'received' ? '接收' : '发送'}</span>
              {viewFormatted && fmt.isJson && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">JSON</span>}
            </div>
            <button className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted" onClick={() => setViewMsg(null)}><X className="w-4 h-4" /></button>
          </div>
          <div className="px-5 py-2 border-b border-border bg-muted/20 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1"><span>Topic: <span className="font-mono text-foreground">{viewMsg.topic}</span></span><span>QoS: {viewMsg.qos}</span><span>Retain: {viewMsg.retain ? 'Yes' : 'No'}</span><span>Size: {viewMsg.size}B</span><span>Time: {viewMsg.time}</span></div>
          <div className="flex-1 overflow-auto p-4"><pre className="text-xs font-mono whitespace-pre-wrap text-foreground">{viewFormatted && fmt.isJson ? renderJsonHighlighted(fmt.parsed) : viewMsg.payload}</pre></div>
          <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
            {!viewFormatted ? (<button className="px-3 py-1.5 text-xs rounded-md border border-teal-500/40 text-teal-600 dark:text-teal-400 hover:bg-teal-500/10 flex items-center gap-1.5" onClick={() => { if (fmt.isJson) setViewFormatted(true); else toast.error('非 JSON 格式，无法格式化'); }}><Maximize2 className="w-3 h-3" /> 格式化</button>) : (<button className="px-3 py-1.5 text-xs rounded-md border border-border hover:bg-muted flex items-center gap-1.5" onClick={() => setViewFormatted(false)}>原始</button>)}
            <button className="px-3 py-1.5 text-xs rounded-md border border-border hover:bg-muted flex items-center gap-1.5" onClick={() => { navigator.clipboard.writeText(viewMsg.payload); toast.success('已复制原始内容'); }}><Copy className="w-3 h-3" /> 复制原始</button>
            {viewFormatted && fmt.isJson && <button className="px-3 py-1.5 text-xs rounded-md border border-border hover:bg-muted flex items-center gap-1.5" onClick={() => { navigator.clipboard.writeText(fmt.text); toast.success('已复制格式化内容'); }}><Copy className="w-3 h-3" /> 复制格式化</button>}
          </div>
        </div>
      </div>
    ); })()}
  </>);
}

function LogsView({ logs, onClear }: { logs: LogEntry[]; onClear: () => void }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const filteredLogs = logs.filter(log => { if (filter !== 'all' && log.level !== filter) return false; if (search && !log.message.toLowerCase().includes(search.toLowerCase())) return false; return true; });
  return (<><div className="px-5 py-3 bg-card flex items-center justify-between"><span className="font-semibold text-base">运行日志</span><button className="px-3 py-1.5 text-xs rounded-md border border-border hover:bg-muted transition-colors" onClick={onClear}>清空</button></div><div className="flex-1 overflow-y-auto p-5"><div className="flex gap-3 mb-4"><Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-[120px] h-9 rounded-lg border-border bg-card text-foreground text-xs shadow-none focus-visible:ring-0 focus-visible:border-teal-400"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="all">全部级别</SelectItem><SelectItem value="info">INFO</SelectItem><SelectItem value="warn">WARN</SelectItem><SelectItem value="error">ERROR</SelectItem><SelectItem value="debug">DEBUG</SelectItem></SelectContent></Select><input className="flex-1 px-3 py-2 border border-border rounded-lg text-xs bg-card text-foreground" placeholder="搜索日志..." value={search} onChange={e => setSearch(e.target.value)} /></div><div className="bg-slate-900 rounded-lg p-4 font-mono text-xs space-y-1 max-h-[500px] overflow-y-auto">{filteredLogs.map((log, i) => (<div key={i} className="flex items-start gap-3 text-slate-300"><span className="text-slate-500 whitespace-nowrap">{log.time.split(' ')[1]}</span><span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${log.level === 'info' ? 'bg-blue-600 text-white' : log.level === 'warn' ? 'bg-amber-600 text-white' : log.level === 'error' ? 'bg-red-600 text-white' : 'bg-purple-600 text-white'}`}>{log.level.toUpperCase()}</span><span className="flex-1">{log.message}</span></div>))}{filteredLogs.length === 0 && (<div className="text-center text-slate-500 py-8">暂无日志</div>)}</div></div></>);
}

function ConnectionDialog({ config, onClose, onSave }: { config: MqttConnectionConfig | null; onClose: () => void; onSave: (config: MqttConnectionConfig) => void }) {
  const [tab, setTab] = useState<'basic' | 'advanced' | 'will'>('basic');
  const [form, setForm] = useState<MqttConnectionConfig>(config || { id: generateId(), name: '', protocol: 'mqtt', host: '', port: 1883, clientId: generateClientId(), mqttVersion: '5.0', connectTimeout: 30, keepalive: 60, autoReconnect: true, reconnectPeriod: 3000, cleanStart: true, ssl: false });
  const update = (key: string, value: unknown) => setForm(prev => ({ ...prev, [key]: value }));
  return (<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}><div className="bg-card border border-border rounded-xl w-[520px] max-h-[80vh] overflow-y-auto shadow-xl" onClick={e => e.stopPropagation()}>
    <div className="px-5 py-2 flex justify-between items-center"><h3 className="font-semibold text-base">{config ? '编辑连接' : '新建连接'}</h3><button className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
    <div className="px-5 pt-2 pb-2">
      <div className="flex gap-0 border-b border-border mb-3">{(['basic', 'advanced', 'will'] as const).map(t => (<button key={t} className={`px-4 py-2.5 text-sm border-b-2 transition-colors ${tab === t ? 'border-teal-500 text-teal-600 dark:text-teal-400' : 'border-transparent text-muted-foreground hover:text-foreground'}`} onClick={() => setTab(t)}>{t === 'basic' ? '基础' : t === 'advanced' ? '高级' : '遗嘱消息'}</button>))}</div>
      {tab === 'basic' && (<div className="space-y-4">
        <div><label className="text-xs text-muted-foreground mb-1.5 block">名称</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.name} onChange={e => update('name', e.target.value)} placeholder="我的连接" /></div>
        <div className="grid grid-cols-[110px_1fr_90px] gap-3"><div><label className="text-xs text-muted-foreground mb-1.5 block">协议</label><Select value={form.protocol} onValueChange={v => update('protocol', v)}><SelectTrigger className="w-full h-9 rounded-lg border-border bg-background text-foreground shadow-none focus-visible:ring-0 focus-visible:border-teal-400"><SelectValue /></SelectTrigger><SelectContent position="popper" align="start"><SelectItem value="mqtt">mqtt://</SelectItem><SelectItem value="mqtts">mqtts://</SelectItem><SelectItem value="ws">ws://</SelectItem><SelectItem value="wss">wss://</SelectItem></SelectContent></Select></div><div><label className="text-xs text-muted-foreground mb-1.5 block">服务器地址</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.host} onChange={e => update('host', e.target.value)} placeholder="192.168.1.100" /></div><div><label className="text-xs text-muted-foreground mb-1.5 block">端口</label><input type="number" className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.port} onChange={e => update('port', Number(e.target.value))} /></div></div>
        <div><label className="text-xs text-muted-foreground mb-1.5 block">Client ID</label><div className="flex gap-2"><input className="flex-1 px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground font-mono" value={form.clientId} onChange={e => update('clientId', e.target.value)} /><button type="button" className="px-3 py-2 border border-border rounded-lg bg-muted/50 hover:bg-muted text-sm transition-colors" onClick={() => update('clientId', generateClientId())}><RefreshCw className="w-4 h-4" /></button></div></div>
        <div className="grid grid-cols-2 gap-3"><div><label className="text-xs text-muted-foreground mb-1.5 block">用户名</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.username || ''} onChange={e => update('username', e.target.value)} placeholder="可选" /></div><div><label className="text-xs text-muted-foreground mb-1.5 block">密码</label><input type="password" className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.password || ''} onChange={e => update('password', e.target.value)} placeholder="可选" /></div></div>
      </div>)}
      {tab === 'advanced' && (<div className="space-y-4">
        <div className="grid grid-cols-2 gap-3"><div><label className="text-xs text-muted-foreground mb-1.5 block">MQTT 版本</label><Select value={form.mqttVersion} onValueChange={v => update('mqttVersion', v)}><SelectTrigger className="w-full h-9 rounded-lg border-border bg-background text-foreground shadow-none focus-visible:ring-0 focus-visible:border-teal-400"><SelectValue /></SelectTrigger><SelectContent position="popper" align="start"><SelectItem value="5.0">5.0</SelectItem><SelectItem value="3.1.1">3.1.1</SelectItem><SelectItem value="3.1">3.1</SelectItem></SelectContent></Select></div><div><label className="text-xs text-muted-foreground mb-1.5 block">连接超时（秒）</label><input type="number" className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.connectTimeout} onChange={e => update('connectTimeout', Number(e.target.value))} /></div></div>
        <div className="grid grid-cols-2 gap-3"><div><label className="text-xs text-muted-foreground mb-1.5 block">Keep Alive（秒）</label><input type="number" className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.keepalive} onChange={e => update('keepalive', Number(e.target.value))} /></div><div><label className="text-xs text-muted-foreground mb-1.5 block">重连周期（毫秒）</label><input type="number" className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.reconnectPeriod} onChange={e => update('reconnectPeriod', Number(e.target.value))} /></div></div>
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 bg-muted/30 rounded-lg">
            <label className="text-sm text-foreground">自动重连</label>
            <button type="button" className={`relative w-11 h-6 rounded-full transition-colors ${form.autoReconnect ? 'bg-primary' : 'bg-muted'}`} onClick={() => update('autoReconnect', !form.autoReconnect)}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.autoReconnect ? 'translate-x-5' : ''}`} />
            </button>
          </div>
          <div className="flex items-center justify-between p-3 bg-muted/30 rounded-lg">
            <label className="text-sm text-foreground">Clean Start</label>
            <button type="button" className={`relative w-11 h-6 rounded-full transition-colors ${form.cleanStart ? 'bg-primary' : 'bg-muted'}`} onClick={() => update('cleanStart', !form.cleanStart)}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.cleanStart ? 'translate-x-5' : ''}`} />
            </button>
          </div>
          <div className="flex items-center justify-between p-3 bg-muted/30 rounded-lg">
            <label className="text-sm text-foreground">SSL/TLS</label>
            <button type="button" className={`relative w-11 h-6 rounded-full transition-colors ${form.ssl ? 'bg-primary' : 'bg-muted'}`} onClick={() => update('ssl', !form.ssl)}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.ssl ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>
      </div>)}
      {tab === 'will' && (<div className="space-y-4">
        <div><label className="text-xs text-muted-foreground mb-1.5 block">遗嘱消息主题</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={form.will?.topic || ''} onChange={e => update('will', { topic: e.target.value, payload: form.will?.payload ?? '', qos: form.will?.qos ?? 0, retain: !!form.will?.retain })} placeholder="will/topic" /></div>
        <div className="grid grid-cols-2 gap-3"><div><label className="text-xs text-muted-foreground mb-1.5 block">QoS</label><Select value={String(form.will?.qos || 0)} onValueChange={v => update('will', { topic: form.will?.topic ?? '', payload: form.will?.payload ?? '', qos: Number(v), retain: !!form.will?.retain })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="0">0 - 最多一次</SelectItem><SelectItem value="1">1 - 至少一次</SelectItem><SelectItem value="2">2 - 仅一次</SelectItem></SelectContent></Select></div><div><label className="text-xs text-muted-foreground mb-1.5 block">保留标志</label><button type="button" role="switch" aria-checked={!!form.will?.retain} onClick={() => update('will', { topic: form.will?.topic ?? '', payload: form.will?.payload ?? '', qos: form.will?.qos ?? 0, retain: !form.will?.retain })} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${form.will?.retain ? 'bg-teal-500' : 'bg-muted-foreground/30'}`}><span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${form.will?.retain ? 'translate-x-5' : 'translate-x-0.5'}`} /></button></div></div>
        <div><label className="text-xs text-muted-foreground mb-1.5 block">遗嘱消息内容</label><textarea className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono bg-background text-foreground min-h-[100px] resize-y" value={form.will?.payload || ''} onChange={e => update('will', { topic: form.will?.topic ?? '', payload: e.target.value, qos: form.will?.qos ?? 0, retain: !!form.will?.retain })} placeholder='{"status": "offline"}' /></div>
      </div>)}
    </div>
    <div className="px-5 py-2 flex justify-end gap-3"><button className="px-4 py-2 text-sm rounded-lg border border-border text-foreground hover:bg-muted transition-colors" onClick={onClose}>取消</button><button className="px-4 py-2 text-sm rounded-lg bg-teal-500 text-white hover:bg-teal-600 transition-colors" onClick={() => onSave(form)}>{config ? '保存' : '创建并连接'}</button></div>
  </div></div>);
}

function FolderDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => void }) {
  const [name, setName] = useState('');
  return (<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}><div className="bg-card border border-border rounded-xl w-[360px] shadow-xl" onClick={e => e.stopPropagation()}>
    <div className="px-5 py-2 flex justify-between items-center"><h3 className="font-semibold text-base">新建分组</h3><button className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
    <div className="px-5 pt-2 pb-2"><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={name} onChange={e => setName(e.target.value)} placeholder="分组名称" autoFocus /></div>
    <div className="px-5 py-2 flex justify-end gap-3"><button className="px-4 py-2 text-sm rounded-lg border border-border text-foreground hover:bg-muted transition-colors" onClick={onClose}>取消</button><button className="px-4 py-2 text-sm rounded-lg bg-teal-500 text-white hover:bg-teal-600 transition-colors" onClick={() => { if (name.trim()) { onCreate(name.trim()); onClose(); } }}>创建</button></div>
  </div></div>);
}

function SubscribeDialog({ onClose, onSubscribe, editSub }: { onClose: () => void; onSubscribe: (topic: string, qos: 0 | 1 | 2, name?: string) => void; editSub?: Subscription | null }) {
  const [topic, setTopic] = useState(editSub?.topic || '');
  const [qos, setQos] = useState<0 | 1 | 2>(editSub?.qos ?? 0);
  const [name, setName] = useState(editSub?.name || '');
  const isEditing = !!editSub;
  return (<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}><div className="bg-card border border-border rounded-xl w-[400px] shadow-xl" onClick={e => e.stopPropagation()}>
    <div className="px-5 py-2 flex justify-between items-center"><h3 className="font-semibold text-base">{isEditing ? '编辑订阅' : '订阅主题'}</h3><button className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
    <div className="px-5 pt-2 pb-2 space-y-4">
      <div><label className="text-xs text-muted-foreground mb-1.5 block">主题 (Topic) *</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono bg-background text-foreground" value={topic} onChange={e => setTopic(e.target.value)} placeholder="topic/name" autoFocus={!isEditing} /></div>
      <div><label className="text-xs text-muted-foreground mb-1.5 block">名称（可选）</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={name} onChange={e => setName(e.target.value)} placeholder="显示名称" autoFocus={isEditing} /></div>
      <div><label className="text-xs text-muted-foreground mb-1.5 block">QoS</label><Select value={String(qos)} onValueChange={v => setQos(Number(v) as 0 | 1 | 2)}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="0">0 - 最多一次</SelectItem><SelectItem value="1">1 - 至少一次</SelectItem><SelectItem value="2">2 - 仅一次</SelectItem></SelectContent></Select></div>
    </div>
    <div className="px-5 py-2 flex justify-end gap-3"><button className="px-4 py-2 text-sm rounded-lg border border-border text-foreground hover:bg-muted transition-colors" onClick={onClose}>取消</button><button className="px-4 py-2 text-sm rounded-lg bg-teal-500 text-white hover:bg-teal-600 transition-colors" onClick={() => { if (topic.trim()) onSubscribe(topic.trim(), qos, name.trim() || undefined); }}>{isEditing ? '保存' : '订阅'}</button></div>
  </div></div>);
}

function SaveMsgDialog({ message, folders, defaultFolderId, onClose, onSave }: { message?: SavedMessage | null; folders: SavedMessageFolder[]; defaultFolderId?: string | null; onClose: () => void; onSave: (msg: SavedMessage) => void }) {
  const [name, setName] = useState(message?.name || '');
  const [topic, setTopic] = useState(message?.topic || '');
  const [payload, setPayload] = useState(message?.payload || '');
  const [qos, setQos] = useState<0 | 1 | 2>(message?.qos || 0);
  const [folderId, setFolderId] = useState<string>(defaultFolderId ?? message?.folderId ?? '');
  const folderOptions = flattenSavedFolders(folders);
  return (<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}><div className="bg-card border border-border rounded-xl w-[440px] shadow-xl" onClick={e => e.stopPropagation()}>
    <div className="px-5 py-2 flex justify-between items-center"><h3 className="font-semibold text-base">{message ? '编辑消息' : '保存消息'}</h3><button className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
    <div className="px-5 pt-2 pb-2 space-y-4">
      <div><label className="text-xs text-muted-foreground mb-1.5 block">名称 *</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background text-foreground" value={name} onChange={e => setName(e.target.value)} placeholder="消息名称" autoFocus /></div>
      <div><label className="text-xs text-muted-foreground mb-1.5 block">Topic *</label><input className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono bg-background text-foreground" value={topic} onChange={e => setTopic(e.target.value)} placeholder="topic/name" /></div>
      <div><label className="text-xs text-muted-foreground mb-1.5 block">QoS</label><Select value={String(qos)} onValueChange={v => setQos(Number(v) as 0 | 1 | 2)}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="0">0 - 最多一次</SelectItem><SelectItem value="1">1 - 至少一次</SelectItem><SelectItem value="2">2 - 仅一次</SelectItem></SelectContent></Select></div>
      <div><label className="text-xs text-muted-foreground mb-1.5 block">保存到分组</label><Select value={folderId} onValueChange={setFolderId}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent position="popper"><SelectItem value="根目录">根目录</SelectItem>{folderOptions.map(o => <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}</SelectContent></Select></div>
      <div><label className="text-xs text-muted-foreground mb-1.5 block">消息内容</label><textarea className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono bg-background text-foreground min-h-[100px] resize-none" value={payload} onChange={e => setPayload(e.target.value)} placeholder='{"key": "value"}' /></div>
    </div>
    <div className="px-5 py-2 flex justify-end gap-3"><button className="px-4 py-2 text-sm rounded-lg border border-border text-foreground hover:bg-muted transition-colors" onClick={onClose}>取消</button><button className="px-4 py-2 text-sm rounded-lg bg-teal-500 text-white hover:bg-teal-600 transition-colors" onClick={() => { if (name.trim() && topic.trim()) onSave({ id: message?.id || generateId(), name: name.trim(), topic: topic.trim(), payload, qos, folderId: folderId || undefined }); }}>保存</button></div>
  </div></div>);
}

function RefMsgDialog({ messages, folders, onClose, onSelect }: { messages: SavedMessage[]; folders: SavedMessageFolder[]; onClose: () => void; onSelect: (msg: SavedMessage) => void }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleFolder = (id: string) => setExpanded(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  
  const renderTree = (folder: SavedMessageFolder, depth: number = 0): React.ReactNode => {
    const isExpanded = expanded.has(folder.id);
    const childMsgs = messages.filter(m => folder.children.includes(m.id));
    const childFolders = folders.filter(f => folder.children.includes(f.id));
    
    return (
      <div key={folder.id}>
        <div className="px-3 py-2 rounded-lg hover:bg-muted cursor-pointer flex items-center gap-2" style={{ paddingLeft: `${12 + depth * 16}px` }} onClick={() => toggleFolder(folder.id)}>
          <ChevronRight className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
          <Folder className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium text-foreground truncate">{folder.name}</span>
        </div>
        {isExpanded && (
          <>
            {childFolders.map(f => renderTree(f, depth + 1))}
            {childMsgs.map(msg => (
              <div key={msg.id} className="px-3 py-2.5 rounded-lg hover:bg-muted cursor-pointer flex items-center gap-3" style={{ paddingLeft: `${28 + depth * 16}px` }} onClick={() => onSelect(msg)}>
                <Send className="w-4 h-4 text-primary" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">{msg.name}</div>
                  <div className="text-xs text-muted-foreground font-mono truncate">{msg.topic}</div>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    );
  };
  
  const rootMsgs = messages.filter(m => !folders.some(f => f.children.includes(m.id)));
  // 扁平模型下只渲染顶层文件夹（未被任何其他文件夹引用的），子文件夹由 renderTree 递归渲染
  const rootFolders = folders.filter(f => !folders.some(pf => pf.children.includes(f.id)));

  return (<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}><div className="bg-card border border-border rounded-xl w-[400px] max-h-[70vh] flex flex-col shadow-xl" onClick={e => e.stopPropagation()}>
    <div className="px-5 py-1.5 flex justify-between items-center"><h3 className="font-semibold text-base">引用已保存消息</h3><button className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button></div>
    <div className="flex-1 overflow-y-auto pt-2 pb-3 px-3 space-y-1">
      {rootMsgs.map(msg => (<div key={msg.id} className="px-3 py-2.5 rounded-lg hover:bg-muted cursor-pointer flex items-center gap-3" onClick={() => onSelect(msg)}><Send className="w-4 h-4 text-primary" /><div className="flex-1 min-w-0"><div className="text-sm font-medium text-foreground truncate">{msg.name}</div><div className="text-xs text-muted-foreground font-mono truncate">{msg.topic}</div></div></div>))}
      {rootFolders.map(f => renderTree(f))}
      {messages.length === 0 && folders.length === 0 && (<div className="text-center text-xs text-muted-foreground py-8">暂无保存消息</div>)}
    </div>
  </div></div>);
}
