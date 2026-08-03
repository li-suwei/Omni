import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect, type ReactNode } from 'react';
import { useConnection } from '@/contexts/ConnectionContext';
import { redisApi } from '@/lib/ipc';
import { exportData, ExportFormat } from '@/lib/export';
import { TtlDateTimePicker, formatDuration, formatDatetimeLocal } from './TtlDateTimePicker';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// 自动按内容撑高的 textarea：无 resize 手柄、无滚动条
function AutoHeightTextarea({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${className ?? ''} resize-none overflow-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
    />
  );
}

// 复制文本到剪贴板
const copyToClipboard = (text: string) => {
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
};

// 转义 Redis 命令中的特殊字符
const escapeRedisArg = (val: string): string => {
  if (/[\s"\\]/.test(val)) {
    return '"' + val.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  }
  return val;
};

interface KeyInfo {
  key: string;
  type: string;
  ttl: number;
}

interface KeyDetailPanelProps {
  keyInfo: KeyInfo;
  onDeleted: () => void;
  onRefresh: () => void;
}

export function KeyDetailPanel({ keyInfo, onDeleted, onRefresh }: KeyDetailPanelProps) {
  const { currentConnection } = useConnection();
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showTtlDialog, setShowTtlDialog] = useState(false);
  const [ttlMode, setTtlMode] = useState<'none' | 'seconds' | 'datetime'>('seconds');
  const [ttlSeconds, setTtlSeconds] = useState('');
  const [ttlDatetime, setTtlDatetime] = useState('');
  const [savingTtl, setSavingTtl] = useState(false);
  const [ttlDisplay, setTtlDisplay] = useState<number>(keyInfo.ttl);
  const [dataVersion, setDataVersion] = useState(0);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);


  // key 变化时同步 ttl 显示
  useEffect(() => {
    setTtlDisplay(keyInfo.ttl);
  }, [keyInfo.ttl, keyInfo.key]);

  const openTtlDialog = () => {
    const now = new Date();
    // 为 datetime 模式预置：有 ttl 用 now+ttl，否则默认 +1 天；秒清零。
    // 日历组件内部自管展示月份与时分秒，这里只给一个初始 ISO 即可。
    const expire = keyInfo.ttl > 0
      ? new Date(now.getTime() + keyInfo.ttl * 1000)
      : new Date(now.getTime() + 86400000);
    expire.setSeconds(0, 0);
    setTtlDatetime(formatDatetimeLocal(expire));

    if (keyInfo.ttl === -1) {
      setTtlMode('none');
      setTtlSeconds('');
    } else if (keyInfo.ttl < 86400) {
      setTtlMode('seconds');
      setTtlSeconds(String(keyInfo.ttl));
    } else {
      setTtlMode('datetime');
    }
    setShowTtlDialog(true);
  };

  const handleSaveTtl = async () => {
    if (!currentConnection) return;
    setSavingTtl(true);
    try {
      let newTtl = keyInfo.ttl;
      if (ttlMode === 'none') {
        await redisApi.executeCommand(currentConnection.id, `PERSIST ${keyInfo.key}`);
        newTtl = -1;
      } else if (ttlMode === 'seconds') {
        const secs = parseInt(ttlSeconds, 10);
        if (!secs || secs <= 0) {
          toast.error('请输入有效的秒数');
          return;
        }
        await redisApi.executeCommand(currentConnection.id, `EXPIRE ${keyInfo.key} ${secs}`);
        newTtl = secs;
      } else if (ttlMode === 'datetime') {
        if (!ttlDatetime) {
          toast.error('请选择日期时间');
          return;
        }
        const timestamp = Math.floor(new Date(ttlDatetime).getTime() / 1000);
        if (timestamp <= Math.floor(Date.now() / 1000)) {
          toast.error('过期时间必须大于当前时间');
          return;
        }
        await redisApi.executeCommand(currentConnection.id, `EXPIREAT ${keyInfo.key} ${timestamp}`);
        newTtl = timestamp - Math.floor(Date.now() / 1000);
      }
      setShowTtlDialog(false);
      toast.info('TTL 设置成功');
      // 触发刷新 key 列表和详情
      onRefresh();
      // 更新本地显示
      setTtlDisplay(newTtl);
      // 强制子组件重新加载数据
      setDataVersion((v) => v + 1);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingTtl(false);
    }
  };

  const handleDelete = async () => {
    if (!currentConnection) return;
    setDeleting(true);
    try {
      await redisApi.deleteKeys(currentConnection.id, [keyInfo.key]);
      setShowDeleteDialog(false);
      // 延迟关闭，让外层 DataPanel 的 toast 有时间显示
      setTimeout(() => {
        onDeleted();
      }, 600);
    } catch (err) {
      toast.error((err as Error).message);
      setDeleting(false);
    }
  };

  const handleRefreshClick = () => {
    onRefresh();
    toast.info('数据已刷新');
  };

  const handleExport = async (format: ExportFormat) => {
    if (!currentConnection) return;
    try {
      await exportData(currentConnection, keyInfo, format);
      setShowExportMenu(false);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden relative">
      {/* Header */}
      <div className="px-5 py-2.5">
        <div className="flex items-center gap-3.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <TypeBadge type={keyInfo.type} />
            <h2 className="text-lg font-semibold text-foreground font-mono truncate">{keyInfo.key}</h2>
          </div>

          {/* TTL chip */}
          <button
            onClick={openTtlDialog}
            className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] text-[11px]  transition-colors cursor-pointer ${
              ttlDisplay === -1
                ? 'bg-muted-foreground/10 border-muted-foreground/20 text-muted-foreground hover:bg-muted-foreground/15'
                : 'bg-amber-500/10 border-amber-500/25 text-amber-400 hover:bg-amber-500/15'
            }`}
            title="设置 TTL"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="font-mono">
              {ttlDisplay === -1 ? '永久' : `TTL ${formatTtlDisplay(ttlDisplay)}`}
            </span>
          </button>

          {/* Actions */}
          <div className="shrink-0 flex items-center gap-2">
            {/* Export */}
            <div className="relative">
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                className="w-8 h-8 grid place-items-center rounded-[6px] border border-border bg-card text-muted-foreground hover:text-foreground hover:border-muted-foreground/40 transition-colors cursor-pointer"
                title="导出"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </button>
              {showExportMenu && (
                <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-xl z-20 py-1 min-w-[120px]">
                  <button
                    onClick={() => handleExport('json')}
                    className="w-full px-3 py-2 text-left text-sm text-foreground/80 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                  >
                    JSON 格式
                  </button>
                  <button
                    onClick={() => handleExport('csv')}
                    className="w-full px-3 py-2 text-left text-sm text-foreground/80 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                  >
                    CSV 格式
                  </button>
                </div>
              )}
            </div>

            {/* Refresh */}
            <button
              onClick={handleRefreshClick}
              className="w-8 h-8 grid place-items-center rounded-[6px] border-border bg-card text-muted-foreground hover:text-foreground hover:border-muted-foreground/40 transition-colors cursor-pointer"
              title="刷新数据"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>

            {/* Delete */}
            <button
              onClick={() => setShowDeleteDialog(true)}
              className="h-8 px-3.5 rounded-[6px] border border-border bg-card text-xs font-medium text-red-400 hover:bg-red-500/10 hover:border-red-500/30 transition-colors cursor-pointer"
              title="删除"
            >
              删除
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {keyInfo.type === 'string' && <StringData key={`${keyInfo.key}-${dataVersion}`} keyName={keyInfo.key} />}
        {keyInfo.type === 'hash' && <HashData key={`${keyInfo.key}-${dataVersion}`} keyName={keyInfo.key} />}
        {keyInfo.type === 'list' && <ListData key={`${keyInfo.key}-${dataVersion}`} keyName={keyInfo.key} />}
        {keyInfo.type === 'set' && <SetData key={`${keyInfo.key}-${dataVersion}`} keyName={keyInfo.key} />}
        {keyInfo.type === 'zset' && <ZSetData key={`${keyInfo.key}-${dataVersion}`} keyName={keyInfo.key} />}
        {!['string', 'hash', 'list', 'set', 'zset'].includes(keyInfo.type) && (
          <div className="p-8 text-center text-muted-foreground/70">
            不支持的数据类型: {keyInfo.type}
          </div>
        )}
      </div>

      {/* TTL Dialog */}
      <Dialog open={showTtlDialog} onOpenChange={setShowTtlDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>设置过期时间 (TTL)</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Mode Tabs */}
            <div className="flex gap-1 p-1 bg-accent rounded-lg">
              {(['none', 'seconds', 'datetime'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setTtlMode(mode)}
                  className={`flex-1 py-2 text-sm rounded-md transition-colors cursor-pointer ${
                    ttlMode === mode
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {mode === 'none' ? '无过期' : mode === 'seconds' ? '秒数' : '指定时间'}
                </button>
              ))}
            </div>

            {ttlMode === 'seconds' && (
              <div className="space-y-2">
                <label className="text-sm text-muted-foreground">过期秒数</label>
                <Input
                  type="number"
                  value={ttlSeconds}
                  onChange={(e) => setTtlSeconds(e.target.value)}
                  placeholder="例如: 3600"
                  min={1}
                />
                <p className="text-xs text-muted-foreground/70">
                  {ttlSeconds && !isNaN(parseInt(ttlSeconds, 10)) && parseInt(ttlSeconds, 10) > 0
                    ? `约 ${formatDuration(parseInt(ttlSeconds, 10))}后过期`
                    : '输入秒数，如 3600 = 1 小时'}
                </p>
              </div>
            )}

            {ttlMode === 'datetime' && (
              <TtlDateTimePicker value={ttlDatetime} onChange={setTtlDatetime} />
            )}

            {ttlMode === 'none' && (
              <div className="py-4 text-center text-muted-foreground text-sm">
                设置后 key 将永久保存，不会自动过期
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowTtlDialog(false)} className="cursor-pointer">
              取消
            </Button>
            <Button onClick={handleSaveTtl} disabled={savingTtl} className="cursor-pointer">
              {savingTtl ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-red-500 flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              确认删除
            </DialogTitle>
            <DialogDescription>
              确定要删除 key <span className="font-mono text-foreground font-medium">{keyInfo.key}</span> 吗？
              <br />此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowDeleteDialog(false)} className="cursor-pointer">
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
              className="cursor-pointer"
            >
              {deleting ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// 友好显示 TTL（秒 + 换算）
function formatTtlDisplay(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (seconds < 3600) return `${mins}m${secs > 0 ? secs + 's' : ''}`;
  const hours = Math.floor(seconds / 3600);
  const remainMins = mins % 60;
  if (seconds < 86400) return `${hours}h${remainMins > 0 ? remainMins + 'm' : ''}`;
  const days = Math.floor(seconds / 86400);
  const remainHours = hours % 24;
  return `${days}d${remainHours > 0 ? remainHours + 'h' : ''}`;
}

function TypeBadge({ type }: { type: string }) {
  const colors: Record<string, string> = {
    string: 'bg-violet-500/20 text-violet-400 border-violet-500/30',
    hash: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    list: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    set: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    zset: 'bg-pink-500/20 text-pink-400 border-pink-500/30',
  };
  return (
    <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${colors[type] || 'bg-slate-500/20 text-muted-foreground border-muted-foreground/30'}`}>
      {type.toUpperCase()}
    </span>
  );
}

// ============ 共享原语 ============

/** 右侧滑出编辑/添加抽屉 */
function EditDrawer({
  open, title, onClose, onSave, saving, children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSave: () => void;
  saving?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <div
        className={`fixed inset-0 bg-black/50 z-40 transition-opacity duration-300 ${
          open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />
      <aside
        className={`fixed inset-y-0 right-0 w-[420px] max-w-[92vw] bg-card z-50 flex flex-col transition-transform duration-300 ease-[cubic-bezier(.4,0,.2,1)] ${
          open ? 'translate-x-0' : 'translate-x-full pointer-events-none'
        }`}
      >
        <div className="px-5 pt-3.5 pb-2 flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">{title}</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pt-2 pb-5 space-y-4">{children}</div>
        <div className="px-5 py-3.5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="h-9 px-4 rounded-md border border-border text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            取消
          </button>
          <button
            onClick={onSave}
            disabled={saving}
            className="h-9 px-4 rounded-md bg-cyan-600 hover:bg-cyan-700 text-white text-sm font-medium disabled:opacity-50 transition-colors"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </aside>
    </>
  );
}

/** 行 hover 时浮现的操作图标 */
function RowActions({
  onEdit, onCopy, onDelete, editTitle = '编辑',
}: {
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
  editTitle?: string;
}) {
  return (
    <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 justify-end transition-opacity">
      <button
        onClick={onEdit}
        className="p-1.5 text-muted-foreground/70 hover:text-cyan-400 hover:bg-cyan-500/10 rounded-md transition-colors"
        title={editTitle}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
      </button>
      <button
        onClick={onCopy}
        className="p-1.5 text-muted-foreground/70 hover:text-foreground hover:bg-accent rounded-md transition-colors"
        title="复制"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
        </svg>
      </button>
      <button
        onClick={onDelete}
        className="p-1.5 text-muted-foreground/70 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors"
        title="删除"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
        </svg>
      </button>
    </div>
  );
}

/** 工具栏搜索框 */
function SearchInput({
  value, onChange, placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-44 h-8 px-2.5 bg-background border border-border rounded-md text-xs font-mono text-foreground focus:outline-none focus:border-cyan-500"
    />
  );
}

/** 工具栏小按钮 */
function ToolBtn({
  onClick, children, primary, title,
}: {
  onClick: () => void;
  children: ReactNode;
  primary?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={
        primary
          ? 'px-2.5 py-1 text-[11px] text-cyan-400 hover:text-cyan-300 border border-cyan-500/30 hover:border-cyan-500/50 rounded-[6px] transition-colors whitespace-nowrap'
          : 'px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground border border-border rounded-[6px] transition-colors whitespace-nowrap'
      }
    >
      {children}
    </button>
  );
}

/** 表格空态行 */
function EmptyRow({ colSpan, text }: { colSpan: number; text: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3.5 py-8 text-center text-muted-foreground/70">{text}</td>
    </tr>
  );
}

// ============ String ============
function StringData({ keyName, onDataChanged }: { keyName: string; onDataChanged?: () => void }) {
  const { currentConnection } = useConnection();
  const [value, setValue] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [view, setView] = useState<'text' | 'json'>('text');
  const isValidJson = useMemo(() => {
    if (!value.trim()) return false;
    try { JSON.parse(value); return true; } catch { return false; }
  }, [value]);

  const loadData = useCallback(async () => {
    if (!currentConnection) return;
    setLoading(true);
    try {
      const res = await redisApi.getString(currentConnection.id, keyName);
      setValue(res.data?.value || '');
    } finally { setLoading(false); }
  }, [currentConnection, keyName]);

  useEffect(() => { loadData(); }, [loadData]);

  const openEdit = () => { setEditValue(value); setDrawerOpen(true); };

  const handleSave = async () => {
    if (!currentConnection) return;
    setSaving(true);
    try {
      await redisApi.setString(currentConnection.id, keyName, editValue);
      setValue(editValue);
      setDrawerOpen(false);
      toast.info('保存成功');
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally { setSaving(false); }
  };

  // JSON 语法高亮
  const renderJsonHighlight = (jsonStr: string) => {
    try {
      const obj = JSON.parse(jsonStr);
      const formatted = JSON.stringify(obj, null, 2);
      return formatted.split('\n').map((line, i) => {
        const highlighted = line
          .replace(/"([^"]+)":/g, '<span class="text-cyan-400">"$1"</span><span class="text-foreground/60">:</span>')
          .replace(/: "([^"]*)"/g, ': <span class="text-emerald-400">"$1"</span>')
          .replace(/: (true|false)/g, ': <span class="text-purple-400">$1</span>')
          .replace(/: (null)/g, ': <span class="text-foreground/40">$1</span>')
          .replace(/: (-?\d+\.?\d*)/g, ': <span class="text-amber-400">$1</span>');
        return <div key={i} dangerouslySetInnerHTML={{ __html: highlighted }} />;
      });
    } catch {
      return jsonStr;
    }
  };

  if (loading) return <div className="p-6 text-muted-foreground/70 text-sm">加载中...</div>;

  const lineCount = value ? value.split('\n').length : 0;
  const showJson = view === 'json' && isValidJson;

  return (
    <div className="px-5 pt-3 pb-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">
          值 · {value.length} 字节 · {lineCount} 行
        </span>
        <div className="flex items-center gap-1.5">
          {isValidJson && (
            <div className="flex rounded-md border border-border overflow-hidden text-[11px]">
              <button
                onClick={() => setView('text')}
                className={`px-2.5 py-1 ${view === 'text' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
              >文本</button>
              <button
                onClick={() => setView('json')}
                className={`px-2.5 py-1 ${view === 'json' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
              >JSON</button>
            </div>
          )}
          <ToolBtn onClick={() => { copyToClipboard(value); toast.info('已复制值'); }} title="复制值">⧉ 复制值</ToolBtn>
          <ToolBtn onClick={() => { copyToClipboard(`SET ${escapeRedisArg(keyName)} ${escapeRedisArg(value)}`); toast.info('命令已复制'); }} title="复制 SET 命令">复制命令</ToolBtn>
          <ToolBtn onClick={openEdit} primary>✎ 编辑</ToolBtn>
        </div>
      </div>
      <pre className="p-3 bg-secondary/40 border border-border/50 rounded-md text-sm font-mono max-h-96 overflow-auto leading-relaxed whitespace-pre-wrap break-all">
        {showJson ? renderJsonHighlight(value) : (value || '(空)')}
      </pre>

      <EditDrawer open={drawerOpen} title="编辑 String" onClose={() => setDrawerOpen(false)} onSave={handleSave} saving={saving}>
        <div>
          <AutoHeightTextarea
            value={editValue}
            onChange={setEditValue}
            className="w-full min-h-[120px] p-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
      </EditDrawer>
    </div>
  );
}

// ============ Hash ============
function HashData({ keyName, onDataChanged }: { keyName: string; onDataChanged?: () => void }) {
  const { currentConnection } = useConnection();
  const [fields, setFields] = useState<{ field: string; value: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [length, setLength] = useState(0);
  const [search, setSearch] = useState('');
  const [drawerMode, setDrawerMode] = useState<'add' | 'edit' | null>(null);
  const [editOrigField, setEditOrigField] = useState('');
  const [editFieldName, setEditFieldName] = useState('');
  const [editValue, setEditValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteField, setDeleteField] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!currentConnection) return;
    setLoading(true);
    try {
      const res = await redisApi.getHash(currentConnection.id, keyName);
      const record = res.data || {};
      setFields(Object.entries(record).map(([field, value]) => ({ field, value })));
      setLength(Object.keys(record).length);
    } finally { setLoading(false); }
  }, [currentConnection, keyName]);

  useEffect(() => { loadData(); }, [loadData]);

  const openAdd = () => {
    setEditOrigField(''); setEditFieldName(''); setEditValue(''); setDrawerMode('add');
  };
  const openEdit = (f: { field: string; value: string }) => {
    setEditOrigField(f.field); setEditFieldName(f.field); setEditValue(f.value); setDrawerMode('edit');
  };

  const handleSave = async () => {
    if (!currentConnection || !editFieldName.trim()) {
      toast.error('字段名不能为空');
      return;
    }
    setSaving(true);
    try {
      if (drawerMode === 'edit' && editFieldName !== editOrigField) {
        await redisApi.deleteHashField(currentConnection.id, keyName, editOrigField);
      }
      await redisApi.setHash(currentConnection.id, keyName, [{ field: editFieldName, value: editValue }]);
      setDrawerMode(null);
      toast.success(drawerMode === 'add' ? '添加成功' : '保存成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally { setSaving(false); }
  };

  const handleDeleteConfirm = async () => {
    if (!currentConnection || !deleteField) return;
    try {
      await redisApi.deleteHashField(currentConnection.id, keyName, deleteField);
      setDeleteField(null);
      toast.success('删除成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
      setDeleteField(null);
    }
  };

  if (loading) return <div className="p-6 text-muted-foreground/70 text-sm">加载中...</div>;

  const q = search.toLowerCase();
  const rows = q ? fields.filter(f => (f.field + ' ' + f.value).toLowerCase().includes(q)) : fields;

  return (
    <div className="px-5 pt-3 pb-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">字段 · {length}</span>
        <div className="flex-1" />
        <SearchInput value={search} onChange={setSearch} placeholder="搜索字段/值" />
        <ToolBtn onClick={() => {
          copyToClipboard(fields.map(f => `HSET ${escapeRedisArg(keyName)} ${escapeRedisArg(f.field)} ${escapeRedisArg(f.value)}`).join('\n'));
          toast.info('命令已复制');
        }} title="复制 HSET 命令">⧉ 复制命令</ToolBtn>
        <ToolBtn onClick={openAdd} primary>+ 添加</ToolBtn>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm table-fixed">
          <thead>
            <tr>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider w-48">字段</th>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider">值</th>
              <th className="px-3.5 py-2 bg-secondary/50 w-24" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {rows.length === 0 ? (
              <EmptyRow colSpan={3} text={q ? '无匹配数据' : '暂无字段'} />
            ) : rows.map(item => (
              <tr key={item.field} className="group hover:bg-secondary/40" onDoubleClick={() => openEdit(item)}>
                <td className="px-3.5 py-2.5 text-emerald-400 font-mono text-sm">
                  <span className="block break-all whitespace-pre-wrap">{item.field}</span>
                </td>
                <td className="px-3.5 py-2.5 text-foreground font-mono text-sm">
                  <span className="block break-all whitespace-pre-wrap">{item.value}</span>
                </td>
                <td className="px-3.5 py-2.5">
                  <RowActions
                    onEdit={() => openEdit(item)}
                    onCopy={() => { copyToClipboard(item.value); toast.info('已复制'); }}
                    onDelete={() => setDeleteField(item.field)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <EditDrawer
        open={drawerMode !== null}
        title={drawerMode === 'add' ? '添加字段' : '编辑字段'}
        onClose={() => setDrawerMode(null)}
        onSave={handleSave}
        saving={saving}
      >
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">字段</label>
          <input
            type="text"
            value={editFieldName}
            onChange={(e) => setEditFieldName(e.target.value)}
            className="w-full h-9 px-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">值</label>
          <AutoHeightTextarea
            value={editValue}
            onChange={setEditValue}
            className="w-full min-h-[80px] p-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
      </EditDrawer>

      <Dialog open={deleteField !== null} onOpenChange={() => setDeleteField(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除字段 <span className="text-foreground font-mono font-medium">{deleteField}</span> 吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteField(null)}>取消</Button>
            <Button variant="destructive" onClick={handleDeleteConfirm}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============ List ============
function ListData({ keyName, onDataChanged }: { keyName: string; onDataChanged?: () => void }) {
  const { currentConnection } = useConnection();
  const [items, setItems] = useState<{ index: number; value: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [length, setLength] = useState(0);
  const [start, setStart] = useState(0);
  const PAGE_SIZE = 50;
  const [search, setSearch] = useState('');
  const [drawerMode, setDrawerMode] = useState<'add' | 'edit' | null>(null);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    if (!currentConnection) return;
    setLoading(true);
    try {
      const lenRes = await redisApi.executeCommand(currentConnection.id, `LLEN ${keyName}`);
      const total = parseInt(lenRes.data?.result || '0', 10);
      setLength(Number.isFinite(total) ? total : 0);
      const res = await redisApi.getList(currentConnection.id, keyName, start, start + PAGE_SIZE - 1);
      const arr = res.data || [];
      setItems(arr.map((value, i) => ({ index: start + i, value })));
    } finally { setLoading(false); }
  }, [currentConnection, keyName, start]);

  useEffect(() => { loadData(); }, [loadData]);

  const openAdd = () => { setEditIndex(null); setEditValue(''); setDrawerMode('add'); };
  const openEdit = (item: { index: number; value: string }) => {
    setEditIndex(item.index); setEditValue(item.value); setDrawerMode('edit');
  };

  const handleSave = async () => {
    if (!currentConnection) return;
    if (drawerMode === 'add' && !editValue.trim()) {
      toast.error('值不能为空');
      return;
    }
    setSaving(true);
    try {
      if (drawerMode === 'add') {
        await redisApi.pushList(currentConnection.id, keyName, editValue, 'right');
        toast.success('添加成功');
      } else if (editIndex !== null) {
        await redisApi.setListItem(currentConnection.id, keyName, editIndex, editValue);
        toast.info('保存成功');
      }
      setDrawerMode(null);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!currentConnection || deleteIndex === null) return;
    const item = items.find(i => i.index === deleteIndex);
    if (!item) { setDeleteIndex(null); return; }
    try {
      const marker = `__DELETE_MARKER_${Date.now()}_${Math.random()}__`;
      await redisApi.setListItem(currentConnection.id, keyName, deleteIndex, marker);
      await redisApi.removeListValue(currentConnection.id, keyName, marker);
      setDeleteIndex(null);
      toast.success('删除成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
      setDeleteIndex(null);
    }
  };

  const totalPages = Math.ceil(length / PAGE_SIZE);
  const currentPage = Math.floor(start / PAGE_SIZE) + 1;

  if (loading) return <div className="p-6 text-muted-foreground/70 text-sm">加载中...</div>;

  const q = search.toLowerCase();
  const rows = q ? items.filter(i => i.value.toLowerCase().includes(q)) : items;

  return (
    <div className="px-5 pt-3 pb-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">元素 · {length}</span>
        <div className="flex-1" />
        <SearchInput value={search} onChange={setSearch} placeholder="搜索值" />
        <ToolBtn onClick={() => {
          copyToClipboard(`RPUSH ${escapeRedisArg(keyName)} ${items.map(i => escapeRedisArg(i.value)).join(' ')}`);
          toast.info('命令已复制');
        }} title="复制 RPUSH 命令（仅当前页）">⧉ 复制命令</ToolBtn>
        <ToolBtn onClick={openAdd} primary>+ 添加</ToolBtn>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm table-fixed">
          <thead>
            <tr>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider w-20">#</th>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider">值</th>
              <th className="px-3.5 py-2 bg-secondary/50 w-24" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {rows.length === 0 ? (
              <EmptyRow colSpan={3} text={q ? '无匹配数据' : '列表为空'} />
            ) : rows.map(item => (
              <tr key={item.index} className="group hover:bg-secondary/40" onDoubleClick={() => openEdit(item)}>
                <td className="px-3.5 py-2.5 text-muted-foreground/70 text-xs font-mono">{item.index}</td>
                <td className="px-3.5 py-2.5 text-foreground font-mono text-sm">
                  <span className="block break-all whitespace-pre-wrap">{item.value}</span>
                </td>
                <td className="px-3.5 py-2.5">
                  <RowActions
                    onEdit={() => openEdit(item)}
                    onCopy={() => { copyToClipboard(item.value); toast.info('已复制'); }}
                    onDelete={() => setDeleteIndex(item.index)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>第 {currentPage} / {totalPages} 页</span>
          <div className="flex gap-2">
            <button
              onClick={() => setStart(Math.max(0, start - PAGE_SIZE))}
              disabled={start === 0}
              className="px-3 py-1 border border-border rounded hover:bg-card disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >上一页</button>
            <button
              onClick={() => setStart(Math.min((totalPages - 1) * PAGE_SIZE, start + PAGE_SIZE))}
              disabled={currentPage >= totalPages}
              className="px-3 py-1 border border-border rounded hover:bg-card disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >下一页</button>
          </div>
        </div>
      )}

      <EditDrawer
        open={drawerMode !== null}
        title={drawerMode === 'add' ? '添加元素' : '编辑元素'}
        onClose={() => setDrawerMode(null)}
        onSave={handleSave}
        saving={saving}
      >
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">值</label>
          <AutoHeightTextarea
            value={editValue}
            onChange={setEditValue}
            className="w-full min-h-[80px] p-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
      </EditDrawer>

      <Dialog open={deleteIndex !== null} onOpenChange={() => setDeleteIndex(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除索引为 <span className="text-foreground font-mono font-medium">{deleteIndex}</span> 的元素吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteIndex(null)}>取消</Button>
            <Button variant="destructive" onClick={handleDelete}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============ Set ============
function SetData({ keyName, onDataChanged }: { keyName: string; onDataChanged?: () => void }) {
  const { currentConnection } = useConnection();
  const [members, setMembers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [card, setCard] = useState(0);
  const [search, setSearch] = useState('');
  const [drawerMode, setDrawerMode] = useState<'add' | 'edit' | null>(null);
  const [editOrigMember, setEditOrigMember] = useState('');
  const [editValue, setEditValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [removeMember, setRemoveMember] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!currentConnection) return;
    setLoading(true);
    try {
      const res = await redisApi.getSet(currentConnection.id, keyName, '0', 500);
      setMembers(res.data?.members || []);
      setCard(res.data?.members?.length || 0);
    } finally { setLoading(false); }
  }, [currentConnection, keyName]);

  useEffect(() => { loadData(); }, [loadData]);

  const openAdd = () => { setEditOrigMember(''); setEditValue(''); setDrawerMode('add'); };
  const openEdit = (m: string) => { setEditOrigMember(m); setEditValue(m); setDrawerMode('edit'); };

  const handleSave = async () => {
    if (!currentConnection || !editValue.trim()) {
      toast.error('成员不能为空');
      return;
    }
    setSaving(true);
    try {
      if (drawerMode === 'edit' && editValue !== editOrigMember) {
        await redisApi.removeSet(currentConnection.id, keyName, editOrigMember);
      }
      await redisApi.addSet(currentConnection.id, keyName, editValue);
      setDrawerMode(null);
      toast.success(drawerMode === 'add' ? '添加成功' : '修改成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally { setSaving(false); }
  };

  const handleRemove = async () => {
    if (!currentConnection || !removeMember) return;
    try {
      await redisApi.removeSet(currentConnection.id, keyName, removeMember);
      setRemoveMember(null);
      toast.success('删除成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (loading) return <div className="p-6 text-muted-foreground/70 text-sm">加载中...</div>;

  const q = search.toLowerCase();
  const rows = q ? members.filter(m => m.toLowerCase().includes(q)) : members;

  return (
    <div className="px-5 pt-3 pb-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">成员 · {card}</span>
        <div className="flex-1" />
        <SearchInput value={search} onChange={setSearch} placeholder="搜索成员" />
        <ToolBtn onClick={() => {
          copyToClipboard(`SADD ${escapeRedisArg(keyName)} ${members.map(m => escapeRedisArg(m)).join(' ')}`);
          toast.info('命令已复制');
        }} title="复制 SADD 命令">⧉ 复制命令</ToolBtn>
        <ToolBtn onClick={openAdd} primary>+ 添加</ToolBtn>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm table-fixed">
          <thead>
            <tr>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider w-16">#</th>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider">成员</th>
              <th className="px-3.5 py-2 bg-secondary/50 w-24" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {rows.length === 0 ? (
              <EmptyRow colSpan={3} text={q ? '无匹配数据' : '集合为空'} />
            ) : rows.map((member, index) => (
              <tr key={member} className="group hover:bg-secondary/40" onDoubleClick={() => openEdit(member)}>
                <td className="px-3.5 py-2.5 text-muted-foreground/70 text-xs">{index + 1}</td>
                <td className="px-3.5 py-2.5 text-foreground font-mono text-sm">
                  <span className="block break-all whitespace-pre-wrap">{member}</span>
                </td>
                <td className="px-3.5 py-2.5">
                  <RowActions
                    onEdit={() => openEdit(member)}
                    onCopy={() => { copyToClipboard(member); toast.info('已复制'); }}
                    onDelete={() => setRemoveMember(member)}
                    editTitle="修改"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <EditDrawer
        open={drawerMode !== null}
        title={drawerMode === 'add' ? '添加成员' : '修改成员'}
        onClose={() => setDrawerMode(null)}
        onSave={handleSave}
        saving={saving}
      >
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">成员</label>
          <AutoHeightTextarea
            value={editValue}
            onChange={setEditValue}
            className="w-full min-h-[80px] p-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
      </EditDrawer>

      <Dialog open={removeMember !== null} onOpenChange={() => setRemoveMember(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除成员 <span className="text-foreground font-mono font-medium">{removeMember}</span> 吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveMember(null)}>取消</Button>
            <Button variant="destructive" onClick={handleRemove}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============ ZSet ============
function ZSetData({ keyName, onDataChanged }: { keyName: string; onDataChanged?: () => void }) {
  const { currentConnection } = useConnection();
  const [members, setMembers] = useState<{ member: string; score: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [card, setCard] = useState(0);
  const [start, setStart] = useState(0);
  const PAGE_SIZE = 50;
  const [search, setSearch] = useState('');
  const [drawerMode, setDrawerMode] = useState<'add' | 'edit' | null>(null);
  const [editOrigMember, setEditOrigMember] = useState('');
  const [editMemberValue, setEditMemberValue] = useState('');
  const [editScore, setEditScore] = useState('');
  const [saving, setSaving] = useState(false);
  const [removeMember, setRemoveMember] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!currentConnection) return;
    setLoading(true);
    try {
      const cardRes = await redisApi.executeCommand(currentConnection.id, `ZCARD ${keyName}`);
      const total = parseInt(cardRes.data?.result || '0', 10);
      setCard(Number.isFinite(total) ? total : 0);
      const res = await redisApi.getZSet(currentConnection.id, keyName, start, start + PAGE_SIZE - 1);
      setMembers(res.data || []);
    } finally { setLoading(false); }
  }, [currentConnection, keyName, start]);

  useEffect(() => { loadData(); }, [loadData]);

  const openAdd = () => { setEditOrigMember(''); setEditMemberValue(''); setEditScore(''); setDrawerMode('add'); };
  const openEdit = (m: { member: string; score: number }) => {
    setEditOrigMember(m.member); setEditMemberValue(m.member); setEditScore(String(m.score)); setDrawerMode('edit');
  };

  const handleSave = async () => {
    if (!currentConnection || !editMemberValue.trim()) {
      toast.error('成员不能为空');
      return;
    }
    const score = Number(editScore);
    if (isNaN(score)) {
      toast.error('分数必须是数字');
      return;
    }
    setSaving(true);
    try {
      if (drawerMode === 'edit' && editMemberValue !== editOrigMember) {
        await redisApi.removeZSet(currentConnection.id, keyName, editOrigMember);
      }
      await redisApi.addZSet(currentConnection.id, keyName, editMemberValue, score);
      setDrawerMode(null);
      toast.success(drawerMode === 'add' ? '添加成功' : '保存成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    } finally { setSaving(false); }
  };

  const handleRemove = async () => {
    if (!currentConnection || !removeMember) return;
    try {
      await redisApi.removeZSet(currentConnection.id, keyName, removeMember);
      setRemoveMember(null);
      toast.success('删除成功');
      await loadData();
      onDataChanged?.();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const totalPages = Math.ceil(card / PAGE_SIZE);
  const currentPage = Math.floor(start / PAGE_SIZE) + 1;

  if (loading) return <div className="p-6 text-muted-foreground/70 text-sm">加载中...</div>;

  const q = search.toLowerCase();
  const rows = q ? members.filter(m => m.member.toLowerCase().includes(q)) : members;

  return (
    <div className="px-5 pt-3 pb-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground tracking-wider uppercase">成员 · {card}</span>
        <div className="flex-1" />
        <SearchInput value={search} onChange={setSearch} placeholder="搜索成员" />
        <ToolBtn onClick={() => {
          copyToClipboard(members.map(m => `ZADD ${escapeRedisArg(keyName)} ${m.score} ${escapeRedisArg(m.member)}`).join('\n'));
          toast.info('命令已复制');
        }} title="复制 ZADD 命令（仅当前页）">⧉ 复制命令</ToolBtn>
        <ToolBtn onClick={openAdd} primary>+ 添加</ToolBtn>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm table-fixed">
          <thead>
            <tr>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider w-16">排名</th>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider w-28">分数</th>
              <th className="px-3.5 py-2 text-left text-[11px] font-semibold text-muted-foreground/70 bg-secondary/50 uppercase tracking-wider">成员</th>
              <th className="px-3.5 py-2 bg-secondary/50 w-24" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {rows.length === 0 ? (
              <EmptyRow colSpan={4} text={q ? '无匹配数据' : '有序集合为空'} />
            ) : rows.map((item, index) => (
              <tr key={item.member} className="group hover:bg-secondary/40" onDoubleClick={() => openEdit(item)}>
                <td className="px-3.5 py-2.5 text-muted-foreground/70 text-xs font-mono">{start + index}</td>
                <td className="px-3.5 py-2.5 text-pink-400 font-mono text-sm">
                  <span className="block break-all whitespace-pre-wrap">{item.score}</span>
                </td>
                <td className="px-3.5 py-2.5 text-foreground font-mono text-sm">
                  <span className="block break-all whitespace-pre-wrap">{item.member}</span>
                </td>
                <td className="px-3.5 py-2.5">
                  <RowActions
                    onEdit={() => openEdit(item)}
                    onCopy={() => { copyToClipboard(item.member); toast.info('已复制'); }}
                    onDelete={() => setRemoveMember(item.member)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>第 {currentPage} / {totalPages} 页</span>
          <div className="flex gap-2">
            <button
              onClick={() => setStart(Math.max(0, start - PAGE_SIZE))}
              disabled={start === 0}
              className="px-3 py-1 border border-border rounded hover:bg-card disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >上一页</button>
            <button
              onClick={() => setStart(Math.min((totalPages - 1) * PAGE_SIZE, start + PAGE_SIZE))}
              disabled={currentPage >= totalPages}
              className="px-3 py-1 border border-border rounded hover:bg-card disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >下一页</button>
          </div>
        </div>
      )}

      <EditDrawer
        open={drawerMode !== null}
        title={drawerMode === 'add' ? '添加成员' : '编辑成员'}
        onClose={() => setDrawerMode(null)}
        onSave={handleSave}
        saving={saving}
      >
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">分数</label>
          <input
            type="text"
            value={editScore}
            onChange={(e) => setEditScore(e.target.value)}
            className="w-full h-9 px-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">成员</label>
          <AutoHeightTextarea
            value={editMemberValue}
            onChange={setEditMemberValue}
            className="w-full min-h-[80px] p-3 bg-background border border-border rounded-md text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500"
          />
        </div>
      </EditDrawer>

      <Dialog open={removeMember !== null} onOpenChange={() => setRemoveMember(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除成员 <span className="text-foreground font-mono font-medium">{removeMember}</span> 吗？此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveMember(null)}>取消</Button>
            <Button variant="destructive" onClick={handleRemove}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
