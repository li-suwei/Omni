import { useState, useEffect, useRef } from 'react';
import { useConnection, type SavedConnection } from '@/contexts/ConnectionContext';
import { ConnectionDialog } from '@/components/ConnectionDialog';
import { Dashboard } from '@/components/Dashboard';
import { DataPanel } from '@/components/DataPanel';
import { CommandPanel } from '@/components/CommandPanel';
import { redisApi } from '@/lib/ipc';
import { Plus, Edit2, Trash2, Database, LayoutDashboard, Table2, Terminal, Power, PowerOff } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';

type View = 'dashboard' | 'data' | 'command';

export function RedisTool() {
  const { currentConnection, savedConnections, setCurrentConnection, removeConnection, updateLastUsed, saveConnection } = useConnection();
  const [view, setView] = useState<View>('dashboard');
  const [showConnectionDialog, setShowConnectionDialog] = useState(false);
  const [editingConnection, setEditingConnection] = useState<SavedConnection | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; conn: SavedConnection } | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [pageSize, setPageSize] = useState(500);
  const [showPageSizePopover, setShowPageSizePopover] = useState(false);
  const [tempPageSize, setTempPageSize] = useState('500');
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [confirmDeleteConn, setConfirmDeleteConn] = useState<SavedConnection | null>(null);
  // 连接是否已在后端连接池中就绪。子视图（Dashboard/DataPanel/CommandPanel）的
  // 数据加载 effect 执行顺序早于本组件的建连 effect（React 子先父后），若不门控，
  // 首次加载必命中 "Connection not found"。故先建连成功再渲染子视图。
  const [connectionReady, setConnectionReady] = useState(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 选中连接时建立后端连接（写入连接池），供 Dashboard / DataPanel / CommandPanel 复用。
  // 按 id + dbIndex 触发：切换 db 时重建连接，切换同名连接不重复建连。
  // 必须等 connect 成功后再置 connectionReady=true，子视图才挂载，避免子 effect
  // 先于本 effect 执行导致 "Connection not found"。
  useEffect(() => {
    if (!currentConnection) {
      setConnectionReady(false);
      return;
    }
    const conn = currentConnection;
    let cancelled = false;
    setConnectionReady(false);
    redisApi
      .connect({
        id: conn.id,
        name: conn.name,
        host: conn.host,
        port: conn.port,
        password: conn.password,
        db: conn.dbIndex ?? 0,
        ssl: !!conn.sslEnabled,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setConnectionReady(true);
        } else {
          toast.error(`连接失败：${res.message || '未知错误'}`);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        toast.error(`连接失败：${(err as Error).message}`);
      });
    return () => {
      cancelled = true;
      // 切换连接 / 切换 db / 卸载（切菜单）时断开旧连接，防止后端连接池残留
      try { redisApi.disconnect(conn.id); } catch { /* ignore */ }
    };
  }, [currentConnection?.id, currentConnection?.dbIndex]);

  // 切菜单（真实卸载）时清除当前连接，避免切回时自动重连。
  // 用延迟 + ref 跳过 React.StrictMode 的合成卸载（dev 下 mount→cleanup→mount）。
  const currentConnRef = useRef<SavedConnection | null>(null);
  useEffect(() => { currentConnRef.current = currentConnection; });
  const stableRef = useRef(false);
  useEffect(() => {
    stableRef.current = false;
    const t = setTimeout(() => { stableRef.current = true; }, 0);
    return () => {
      clearTimeout(t);
      if (!stableRef.current) return; // StrictMode 合成卸载，跳过
      if (currentConnRef.current) {
        setCurrentConnection(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNewConnection = () => {
    setEditingConnection(null);
    setShowConnectionDialog(true);
  };

  const handleEditConnection = (conn: SavedConnection) => {
    setContextMenu(null);
    setEditingConnection(conn);
    setShowConnectionDialog(true);
  };

  const handleConnect = async (conn: SavedConnection) => {
    setContextMenu(null);
    // 先切换连接（驱动建连 effect），updateLastUsed 失败也不能阻断连接。
    setCurrentConnection(conn);
    toast.success(`已连接到「${conn.name}」`);
    updateLastUsed(conn.id).catch(() => {});
  };

  const handleDisconnect = async () => {
    if (!currentConnection) return;
    setContextMenu(null);
    setDisconnecting(true);
    try {
      await redisApi.disconnect(currentConnection.id);
    } catch {
      // 忽略
    }
    setCurrentConnection(null);
    setDisconnecting(false);
    toast.success('已断开连接');
  };

  const handleDeleteConnection = async (conn: SavedConnection) => {
    setContextMenu(null);
    if (currentConnection?.id === conn.id) {
      setCurrentConnection(null);
    }
    await removeConnection(conn.id);
    toast.success(`连接「${conn.name}」已删除`);
  };

  const handleRightClick = (e: React.MouseEvent, conn: SavedConnection) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, conn });
  };

  const handleSwitchDb = async (db: number) => {
    if (!currentConnection) return;
    // 先断开旧连接（确保后端重建连接时使用新的 db）
    try {
      await redisApi.disconnect(currentConnection.id);
    } catch {
      // 忽略断开错误
    }
    // 连接身份按 dbIndex 区分（见 connect effect deps 与子视图 key），
    // 这里必须更新 dbIndex 才能触发重建连接；之前误写成 db 字段导致不重连。
    const newConn = { ...currentConnection, dbIndex: db };
    setCurrentConnection(newConn);
    // 同步更新保存的连接配置中的 db，下次切换连接时能恢复正确的 db
    await saveConnection(newConn);
  };

  return (
    <div className="flex h-full">
      {/* 左侧：导航 + 连接列表 */}
      <div className="w-60 bg-sidebar flex flex-col">
        {/* 顶部标题区 */}
        <div className="px-[18px] pt-3 pb-2">
          <div className="flex items-center gap-2.5">
            <div className="w-[30px] h-[30px] rounded-lg bg-cyan-500/10 border border-cyan-500/20 grid place-items-center text-cyan-400">
              <Database className="w-4 h-4" strokeWidth={2} />
            </div>
            <div>
              <div className="text-sm font-semibold text-sidebar-foreground leading-tight">Redis</div>
              <div className="text-[11px] text-muted-foreground/60 mt-0.5 flex items-center gap-1.5">
                <span className={`w-[7px] h-[7px] rounded-full ${currentConnection ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]' : 'bg-muted-foreground/30'}`} />
                {currentConnection ? '已连接' : '未连接'}
              </div>
            </div>
          </div>
        </div>

        {/* 导航区 */}
        <div className="px-2 pb-1">
          <div className="space-y-0.5">
            <NavItem label="概览" icon="dashboard" active={view === 'dashboard'} onClick={() => setView('dashboard')} currentConnection={!!currentConnection} />
            <NavItem label="数据操作" icon="data" active={view === 'data'} onClick={() => setView('data')} currentConnection={!!currentConnection} />
            <NavItem label="命令终端" icon="command" active={view === 'command'} onClick={() => setView('command')} currentConnection={!!currentConnection} />
          </div>
        </div>

        {/* 连接列表区 */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-3 pt-1 pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-muted-foreground/70 tracking-wider uppercase">连接</span>
              </div>
              <button
                onClick={handleNewConnection}
                className="p-1 rounded hover:bg-sidebar-accent text-sidebar-foreground/60 hover:text-cyan-400 transition-colors"
                title="新建连接"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {savedConnections.length === 0 && (
              <div className="text-center py-8 text-sidebar-foreground/40 text-sm">
                暂无连接，点击 + 添加
              </div>
            )}
            {savedConnections.map((conn) => {
                const isActive = currentConnection?.id === conn.id;
                return (
                  <div
                    key={conn.id}
                    onClick={() => !isActive && handleConnect(conn)}
                    onContextMenu={(e) => handleRightClick(e, conn)}
                    className={`group relative rounded-lg border transition-colors cursor-pointer my-0.5 ${
                      isActive
                        ? 'bg-accent border-cyan-500/25'
                        : 'border-transparent hover:bg-secondary'
                    }`}
                  >
                    <div className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        {isActive && disconnecting ? (
                          <div className="w-[7px] h-[7px] rounded-full bg-amber-400 shrink-0 animate-pulse" />
                        ) : isActive ? (
                          <div className="w-[7px] h-[7px] rounded-full bg-emerald-400 shrink-0 shadow-[0_0_6px_rgba(52,211,153,0.5)]" />
                        ) : (
                          <div className="w-[7px] h-[7px] rounded-full bg-muted-foreground/30 shrink-0" />
                        )}
                        <span className={`text-sm font-medium truncate flex-1 ${
                          isActive ? 'text-cyan-400' : 'text-sidebar-foreground/80'
                        }`}>
                          {conn.name}
                        </span>
                      </div>
                      <div className="mt-0.5 ml-[15px] text-[11px] text-muted-foreground/50 font-mono truncate">
                        {conn.host}:{conn.port} · db{conn.dbIndex || 0}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>

          {/* 数据库选择（网格快速选择） */}
          {currentConnection && (
            <div className="shrink-0 px-3 py-2.5">
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] font-medium text-sidebar-foreground/40 tracking-wider">数据库</label>
                <span className="text-[11px] font-mono text-cyan-400/80">db{currentConnection.dbIndex || 0}</span>
              </div>
              <div className="grid grid-cols-8 gap-1">
                {Array.from({ length: 16 }, (_, i) => i).map((db) => (
                  <button
                    key={db}
                    onClick={() => handleSwitchDb(db)}
                    disabled={!currentConnection}
                    className={`h-[26px] text-[11px] font-mono rounded-[6px] transition-all cursor-pointer grid place-items-center ${
                      currentConnection?.dbIndex === db
                        ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 font-semibold'
                        : 'bg-secondary text-muted-foreground border border-transparent hover:bg-accent hover:text-foreground'
                    }`}
                  >
                    {db}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 每页加载条数：点击数字内联编辑 */}
          {currentConnection && (
            <div className="shrink-0 px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-sidebar-foreground/40 tracking-wider">每批</span>
                {showPageSizePopover ? (
                  <input
                    type="number"
                    min="10"
                    value={tempPageSize}
                    autoFocus
                    onChange={(e) => setTempPageSize(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const n = parseInt(tempPageSize, 10);
                        if (n >= 10) { setPageSize(n); setShowPageSizePopover(false); }
                      } else if (e.key === 'Escape') {
                        setShowPageSizePopover(false);
                      }
                    }}
                    onBlur={() => {
                      const n = parseInt(tempPageSize, 10);
                      if (n >= 10) setPageSize(n);
                      setShowPageSizePopover(false);
                    }}
                    className="w-16 px-1.5 py-0.5 text-[11px] bg-background border border-cyan-500/50 rounded text-cyan-400 font-mono focus:outline-none focus:border-cyan-500"
                  />
                ) : (
                  <button
                    onClick={() => { setTempPageSize(String(pageSize)); setShowPageSizePopover(true); }}
                    className="text-[11px] text-cyan-400/80 hover:text-cyan-400 font-mono cursor-pointer transition-colors px-1 py-0.5 rounded hover:bg-cyan-500/10"
                    title="点击调整每批加载条数"
                  >
                    {pageSize}
                  </button>
                )}
                <span className="text-[11px] text-sidebar-foreground/40">条</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 右侧：主内容区 */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-hidden">
          {!currentConnection ? (
            <WelcomePage onAddConnection={handleNewConnection} />
          ) : !connectionReady ? (
            <div className="h-full flex items-center justify-center text-muted-foreground">
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
                <span className="text-sm">正在连接 {currentConnection.host}:{currentConnection.port}…</span>
              </div>
            </div>
          ) : view === 'dashboard' ? (
            <Dashboard key={`${currentConnection.id}-${currentConnection.dbIndex || 0}`} />
          ) : view === 'data' ? (
            <DataPanel key={`${currentConnection.id}-${currentConnection.dbIndex || 0}`} pageSize={pageSize} />
          ) : (
            <CommandPanel key={`${currentConnection.id}-${currentConnection.dbIndex || 0}`} />
          )}
        </div>
      </div>

      {showConnectionDialog && (
        <ConnectionDialog
          editingConnection={editingConnection}
          onClose={() => setShowConnectionDialog(false)}
        />
      )}

      {/* 右键菜单 */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed z-50 min-w-[160px] rounded-lg border border-border/60 bg-popover text-popover-foreground shadow-xl py-1"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {currentConnection?.id !== contextMenu.conn.id ? (
            <button
              onClick={() => handleConnect(contextMenu.conn)}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-accent transition-colors text-left cursor-pointer"
            >
              <Power className="w-4 h-4 text-emerald-500" />
              连接
            </button>
          ) : (
            <button
              onClick={handleDisconnect}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-accent transition-colors text-left cursor-pointer"
            >
              <PowerOff className="w-4 h-4 text-amber-500" />
              断开连接
            </button>
          )}
          <div className="h-px bg-border/50 my-1" />
          <button
            onClick={() => handleEditConnection(contextMenu.conn)}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-accent transition-colors text-left cursor-pointer"
          >
            <Edit2 className="w-4 h-4 text-muted-foreground" />
            编辑
          </button>
          <button
            onClick={() => setConfirmDeleteConn(contextMenu.conn)}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-destructive/10 hover:text-destructive transition-colors text-left cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            删除
          </button>
        </div>
      )}

      {/* 删除连接确认弹窗 */}
      <AlertDialog open={!!confirmDeleteConn} onOpenChange={(open: boolean) => { if (!open) setConfirmDeleteConn(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除连接</AlertDialogTitle>
            <AlertDialogDescription>
              确定删除连接「{confirmDeleteConn?.name}」吗？此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmDeleteConn(null)}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (confirmDeleteConn) await handleDeleteConnection(confirmDeleteConn);
                setConfirmDeleteConn(null);
              }}
              className="bg-red-500 hover:bg-red-600"
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function NavItem({ label, icon, active, onClick, currentConnection }: { label: string; icon: string; active: boolean; onClick: () => void; currentConnection: boolean }) {
  const Icon = icon === 'dashboard' ? LayoutDashboard : icon === 'data' ? Table2 : Terminal;
  return (
    <button
      onClick={onClick}
      disabled={!currentConnection}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors mb-0.5 border ${
        active
          ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20'
          : currentConnection
          ? 'text-sidebar-foreground/70 hover:bg-secondary hover:text-sidebar-foreground border-transparent'
          : 'text-sidebar-foreground/30 cursor-not-allowed border-transparent'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {label}
    </button>
  );
}

function WelcomePage({ onAddConnection }: { onAddConnection: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center max-w-lg px-8">
        <div className="mb-8 flex justify-center">
          <div className="relative">
            <div className="absolute inset-0 bg-cyan-500/20 blur-3xl rounded-full" />
            <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/30">
              <Database className="w-10 h-10 text-foreground" />
            </div>
          </div>
        </div>
        <h1 className="text-2xl font-bold text-foreground mb-3">Redis 可视化管理</h1>
        <p className="text-muted-foreground mb-8 leading-relaxed">
          支持 5 种数据类型操作、命令终端、数据导出等功能。
          <br />
          先添加一个 Redis 连接开始使用吧。
        </p>
        <button
          onClick={onAddConnection}
          className="px-6 py-3 bg-gradient-to-r from-cyan-500 to-blue-600 text-foreground font-medium rounded-xl hover:shadow-lg hover:shadow-cyan-500/30 transition-all"
        >
          添加 Redis 连接
        </button>
        <div className="mt-12 grid grid-cols-2 gap-4 text-left">
          <FeatureCard title="多种数据类型" desc="String / Hash / List / Set / ZSet" />
          <FeatureCard title="命令终端" desc="自定义命令 + 历史记录" />
          <FeatureCard title="树形浏览" desc="按 : 自动分组 Key" />
          <FeatureCard title="数据导出" desc="JSON / CSV 一键导出" />
        </div>
      </div>
    </div>
  );
}

function FeatureCard({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="p-4 rounded-xl bg-card/50 border border-border/50">
      <div className="text-sm font-medium text-foreground mb-1">{title}</div>
      <div className="text-xs text-muted-foreground/60">{desc}</div>
    </div>
  );
}
