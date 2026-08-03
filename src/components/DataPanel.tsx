import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { useConnection } from '@/contexts/ConnectionContext';
import { useSettings } from '@/contexts/SettingsContext';
import { redisApi } from '@/lib/ipc';
import { KeyDetailPanel } from './KeyDetailPanel';
import { TtlDateTimePicker } from './TtlDateTimePicker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface KeyItem {
  key: string;
  type: string;
  ttl: number;
}

interface TreeNode {
  name: string;
  fullPath: string;
  children?: Map<string, TreeNode>;
  key?: KeyItem;
  count: number;
}

const TYPE_COLORS: Record<string, string> = {
  string: 'bg-violet-500/20 text-violet-400 border-violet-500/30',
  hash: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  list: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  set: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  zset: 'bg-pink-500/20 text-pink-400 border-pink-500/30',
  none: 'bg-slate-500/20 text-muted-foreground border-muted-foreground/30',
};

type ViewMode = 'tree' | 'list';

export function DataPanel({ pageSize }: { pageSize: number }) {
  const { currentConnection } = useConnection();
  const { settings } = useSettings();
  const [keys, setKeys] = useState<KeyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const [pattern, setPattern] = useState('*');
  const [selectedKey, setSelectedKey] = useState<KeyItem | null>(null);
  const [cursor, setCursor] = useState<string>('0');
  const [hasMore, setHasMore] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newType, setNewType] = useState<string>('string');
  const [newValue, setNewValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  // 新增 key - 列表式数据
  const [listItems, setListItems] = useState<string[]>(['']);
  const [setItems, setSetItems] = useState<string[]>(['']);
  const [hashItems, setHashItems] = useState<{ field: string; value: string }[]>([
    { field: '', value: '' },
  ]);
  const [zsetItems, setZsetItems] = useState<{ member: string; score: string }[]>([
    { member: '', score: '' },
  ]);
  // 新增行输入
  const [newListInput, setNewListInput] = useState('');
  const [newSetInput, setNewSetInput] = useState('');
  const [newHashFieldInput, setNewHashFieldInput] = useState('');
  const [newHashValueInput, setNewHashValueInput] = useState('');
  const [newZsetMemberInput, setNewZsetMemberInput] = useState('');
  const [newZsetScoreInput, setNewZsetScoreInput] = useState('');
  const [newTtlMode, setNewTtlMode] = useState<'none' | 'seconds' | 'datetime'>('none');
  const [newTtl, setNewTtl] = useState('');
  const [newTtlDate, setNewTtlDate] = useState('');
  const [addingKey, setAddingKey] = useState(false);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'single' | 'batch'; key?: string; count?: number } | null>(null);

  const loadKeys = useCallback(async (overridePattern?: string) => {
    if (!currentConnection) return;

    // 允许调用方直接传入 pattern，避免依赖 setPattern 的异步更新（否则会用到上一次的旧 pattern）
    // 注意：作为 onClick / onRefresh 回调时会收到事件对象，需判断类型
    const effectivePattern = typeof overridePattern === 'string' ? overridePattern : pattern;

    setLoading(true);
    try {
      const res = await redisApi.getKeys(currentConnection.id, effectivePattern, '0', pageSize);
      const result = res.data;
      if (result) {
        setKeys(result.keys);
        setCursor(result.cursor);
        setHasMore(result.cursor !== '0');
      }
    } catch {
      setKeys([]);
      setHasMore(false);
    } finally {
      setLoading(false);
    }
  }, [currentConnection, pattern, pageSize]);

  const loadMore = useCallback(async (overridePattern?: string) => {
    if (!currentConnection || cursor === '0') return;

    // 允许调用方直接传入 pattern，避免依赖 setPattern 的异步更新（与 loadKeys 保持一致）
    // 注意：作为 onClick 回调时会收到事件对象，需判断类型
    const effectivePattern = typeof overridePattern === 'string' ? overridePattern : pattern;

    setLoading(true);
    try {
      const res = await redisApi.getKeys(currentConnection.id, effectivePattern, cursor, pageSize);
      const result = res.data;
      if (result) {
        setKeys((prev) => [...prev, ...result.keys]);
        setCursor(result.cursor);
        setHasMore(result.cursor !== '0');
      }
    } finally {
      setLoading(false);
    }
  }, [currentConnection, pattern, cursor, pageSize]);

  const loadAll = useCallback(async (overridePattern?: string) => {
    if (!currentConnection) return;

    // 允许传入 pattern（搜索时用），否则用当前 pattern 状态
    const effectivePattern = typeof overridePattern === 'string' ? overridePattern : pattern;

    setLoadingAll(true);
    setLoading(true);
    let allKeys: KeyItem[] = [];
    let curCursor = '0';

    try {
      // 分批加载直到 cursor 回到 0
      let iteration = 0;
      const batchSize = 2000; // 加载全部时每批多取一些
      while (true) {
        const res = await redisApi.getKeys(currentConnection.id, effectivePattern, curCursor, batchSize);
        const result = res.data;
        if (!result) break;
        allKeys = [...allKeys, ...result.keys];
        curCursor = result.cursor;
        iteration++;

        // 每批更新一次界面，避免长时间空白
        if (iteration % 3 === 0 || result.cursor === '0') {
          setKeys([...allKeys]);
        }

        if (result.cursor === '0' || curCursor === '0') break;
      }
      setKeys(allKeys);
      setCursor('0');
      setHasMore(false);
    } catch {
      // 出错就保留已加载的
    } finally {
      setLoading(false);
      setLoadingAll(false);
    }
  }, [currentConnection, pattern]);

  // 搜索防抖 + 初始加载：输入搜索词时分页加载，清空时恢复正常分页
  useEffect(() => {
    if (!currentConnection) return;
    const timer = setTimeout(() => {
      const q = searchQuery.trim();
      // 大小写不敏感：把每个字母转成 [aA] 形式的 glob 字符集（Redis SCAN MATCH 支持）
      const nextPattern = q ? `*${toCaseInsensitiveGlob(q)}*` : '*';
      setPattern(nextPattern);
      // 搜索时一次性扫描整个 keyspace，把所有匹配的 key 都加载出来（不需要再点“加载更多”）；
      // 清空搜索词时恢复普通分页加载。直接传 pattern，避免读取到尚未更新的旧 pattern。
      if (q) {
        void loadAll(nextPattern);
      } else {
        void loadKeys(nextPattern);
      }
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentConnection, searchQuery]);

  // 类型筛选后的 keys（搜索由后端 SCAN 完成）
  const filteredKeys = useMemo(() => {
    let result = keys;
    if (typeFilter !== 'all') {
      result = result.filter((k) => k.type === typeFilter);
    }
    return result;
  }, [keys, typeFilter]);

  // 构建树形结构（树视图用，包含所有过滤后的 key）
  const filteredTree = useMemo(() => buildTree(filteredKeys), [filteredKeys]);

  // 选中的 key 在 keys 列表更新时同步 ttl 等信息
  useEffect(() => {
    if (selectedKey) {
      const updated = keys.find((k) => k.key === selectedKey.key);
      if (updated && updated.ttl !== selectedKey.ttl) {
        setSelectedKey(updated);
      }
    }
  }, [keys, selectedKey]);

  const handleDeleteSelected = () => {
    if (!currentConnection || selectedKeys.size === 0) return;
    setDeleteTarget({ type: 'batch', count: selectedKeys.size });
    setShowDeleteDialog(true);
  };

  const confirmDelete = async () => {
    if (!currentConnection || !deleteTarget) return;
    try {
      if (deleteTarget.type === 'batch') {
        await redisApi.deleteKeys(currentConnection.id, Array.from(selectedKeys));
        setKeys((prev) => prev.filter((k) => !selectedKeys.has(k.key)));
        setSelectedKeys(new Set());
        if (selectedKey && selectedKeys.has(selectedKey.key)) {
          setSelectedKey(null);
        }
        toast.success(`已删除 ${deleteTarget.count} 个 key`);
      } else if (deleteTarget.type === 'single' && deleteTarget.key) {
        await redisApi.deleteKeys(currentConnection.id, [deleteTarget.key]);
        setKeys((prev) => prev.filter((k) => k.key !== deleteTarget.key));
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          next.delete(deleteTarget.key!);
          return next;
        });
        if (selectedKey?.key === deleteTarget.key) {
          setSelectedKey(null);
        }
        toast.success('已删除 key');
      }
    } catch {
      toast.error('删除失败');
    } finally {
      setShowDeleteDialog(false);
      setDeleteTarget(null);
    }
  };

  const toggleSelectAll = () => {
    const visibleKeys = filteredKeys.map((k) => k.key);
    const allSelected = visibleKeys.length > 0 && visibleKeys.every((k) => selectedKeys.has(k));
    if (allSelected) {
      // 取消选中所有可见的
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        visibleKeys.forEach((k) => next.delete(k));
        return next;
      });
    } else {
      // 选中所有可见的
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        visibleKeys.forEach((k) => next.add(k));
        return next;
      });
    }
  };

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleExpand = (path: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const handleKeySelect = (keyItem: KeyItem) => {
    setSelectedKey(keyItem);
  };

  const handleAddKey = async () => {
    if (!currentConnection || !newKey.trim()) return;
    setAddingKey(true);
    try {
      const keyName = newKey.trim();

      // 计算 TTL 秒数
      let ttlSeconds: number | undefined;
      if (newTtlMode === 'seconds' && newTtl.trim()) {
        ttlSeconds = parseInt(newTtl, 10);
      } else if (newTtlMode === 'datetime' && newTtlDate) {
        const targetTime = new Date(newTtlDate).getTime();
        const now = Date.now();
        ttlSeconds = Math.max(1, Math.floor((targetTime - now) / 1000));
      }

      if (newType === 'string') {
        await redisApi.setString(currentConnection.id, keyName, newValue, ttlSeconds);
      } else if (newType === 'list') {
        const values = listItems.map((s) => s.trim()).filter((s) => s.length > 0);
        const finalValues = values.length > 0 ? values : ['item'];
        for (const v of finalValues) {
          await redisApi.pushList(currentConnection.id, keyName, v, 'right');
        }
        if (ttlSeconds && ttlSeconds > 0) {
          await redisApi.executeCommand(currentConnection.id, `EXPIRE ${keyName} ${ttlSeconds}`);
        }
      } else if (newType === 'hash') {
        const fields = hashItems
          .filter((h) => h.field.trim().length > 0)
          .map((h) => ({ field: h.field.trim(), value: h.value }));
        if (fields.length === 0) {
          await redisApi.setHash(currentConnection.id, keyName, [{ field: 'field', value: 'value' }]);
        } else {
          for (const { field, value } of fields) {
            await redisApi.setHash(currentConnection.id, keyName, [{ field, value }]);
          }
        }
        if (ttlSeconds && ttlSeconds > 0) {
          await redisApi.executeCommand(currentConnection.id, `EXPIRE ${keyName} ${ttlSeconds}`);
        }
      } else if (newType === 'set') {
        const members = setItems.map((s) => s.trim()).filter((s) => s.length > 0);
        const finalMembers = members.length > 0 ? members : ['member'];
        // 用专用 SADD 接口按成员数组写入，避免拼命令行时引号/空格被当作字面量。
        await redisApi.setAdd(currentConnection.id, keyName, finalMembers);
        if (ttlSeconds && ttlSeconds > 0) {
          await redisApi.executeCommand(currentConnection.id, `EXPIRE ${keyName} ${ttlSeconds}`);
        }
      } else if (newType === 'zset') {
        const items = zsetItems.filter((z) => z.member.trim().length > 0);
        if (items.length === 0) {
          await redisApi.addZSet(currentConnection.id, keyName, 'member', 0);
        } else {
          for (const { member, score } of items) {
            const s = parseFloat(score) || 0;
            await redisApi.addZSet(currentConnection.id, keyName, member.trim(), s);
          }
        }
        if (ttlSeconds && ttlSeconds > 0) {
          await redisApi.executeCommand(currentConnection.id, `EXPIRE ${keyName} ${ttlSeconds}`);
        }
      }
      setShowAddDialog(false);
      setNewKey('');
      setNewValue('');
      setListItems(['']);
      setSetItems(['']);
      setHashItems([{ field: '', value: '' }]);
      setZsetItems([{ member: '', score: '' }]);
      setNewListInput('');
      setNewSetInput('');
      setNewHashFieldInput('');
      setNewHashValueInput('');
      setNewZsetMemberInput('');
      setNewZsetScoreInput('');
      setNewTtl('');
      setNewTtlDate('');
      setNewTtlMode('none');
      setNewType('string');
      const newKeyInfo: KeyItem = { key: keyName, type: newType, ttl: ttlSeconds ?? -1 };
      // 先手动加到列表开头，树里立刻能看到
      setKeys((prev) => [newKeyInfo, ...prev.filter((k) => k.key !== keyName)]);
      // 确保新增 key 的一级节点处于展开状态
      const rootPart = keyName.split(':')[0];
      setExpandedNodes((prev) => new Set([...prev, rootPart]));
      // 然后后台刷新完整列表
      loadKeys();
      // 自动选中新增的 key
      setSelectedKey(newKeyInfo);
      toast.success('Key 新增成功');
    } catch (err) {
      toast.error('新增失败：' + (err as Error).message);
    } finally {
      setAddingKey(false);
    }
  };

  return (
      <div className="h-full flex">
        {/* Key List Panel */}
        <div className="w-[360px] flex flex-col bg-card">
          {/* Search & Actions */}
          <div className="px-4 pt-4 pb-2 space-y-3">
            {/* 行1：标题 + 计数 */}
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">键空间</div>
              <div className="text-[11px] text-muted-foreground/60">
                已加载 <b className="text-foreground font-semibold">{filteredKeys.length}</b>
                {keys.length !== filteredKeys.length && <> / 共 <b className="text-foreground font-semibold">{keys.length}</b></>}
                {loadingAll && <span className="text-cyan-400 ml-2">正在加载全部...</span>}
              </div>
            </div>
            {/* 行2：搜索 + 刷新 + 加载全部 */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索 key（包含匹配）"
                  className="w-full h-8 pl-8 pr-10 bg-secondary border border-border rounded-[6px] text-foreground text-sm focus:outline-none focus:border-cyan-500/50"
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 border border-border rounded px-1">/</span>
              </div>
              <button
                onClick={() => loadKeys()}
                disabled={loading || loadingAll}
                className="h-8 w-8 grid place-items-center text-muted-foreground hover:text-foreground hover:bg-accent border border-border rounded-[6px] transition-colors disabled:opacity-50"
                title="刷新"
              >
                <svg className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
              </button>
              <button
                onClick={() => loadAll()}
                disabled={loading || loadingAll || !hasMore}
                className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-accent border border-border rounded-[6px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                title="加载全部 key"
              >
                {loadingAll ? '加载中...' : '加载全部'}
              </button>
            </div>
            {/* 行3：类型筛选 + 视图切换 + 新增 + 批量删除 */}
            <div className="flex items-center gap-2">
              <div className="w-[130px] shrink-0">
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger className="h-8 text-xs w-full bg-secondary border-border rounded-[6px]">
                    <svg className="w-3 h-3 mr-1.5 text-muted-foreground/70 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6h18M6 12h12M10 18h4" />
                    </svg>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent side="bottom" align="start" position="popper" className="w-[130px] max-h-60">
                    <SelectItem value="all">全部类型</SelectItem>
                    <SelectItem value="string"><span className="text-violet-400">● </span>String</SelectItem>
                    <SelectItem value="hash"><span className="text-emerald-400">● </span>Hash</SelectItem>
                    <SelectItem value="list"><span className="text-blue-400">● </span>List</SelectItem>
                    <SelectItem value="set"><span className="text-amber-400">● </span>Set</SelectItem>
                    <SelectItem value="zset"><span className="text-pink-400">● </span>ZSet</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex shrink-0 rounded-[6px] border border-border bg-secondary overflow-hidden">
                <button onClick={() => setViewMode('tree')} className={`h-8 w-8 grid place-items-center transition-colors cursor-pointer ${viewMode === 'tree' ? 'bg-cyan-500/10 text-cyan-400' : 'text-muted-foreground hover:text-foreground'}`} title="树视图">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V7M3 7l2-4h14l2 4M3 7h18M9 11h6M9 15h2" /></svg>
                </button>
                <button onClick={() => setViewMode('list')} className={`h-8 w-8 grid place-items-center transition-colors cursor-pointer ${viewMode === 'list' ? 'bg-cyan-500/10 text-cyan-400' : 'text-muted-foreground hover:text-foreground'}`} title="列表视图">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
                </button>
              </div>
              <div className="flex-1" />
              {selectedKeys.size > 0 && (
                <button onClick={handleDeleteSelected} className="h-8 px-2.5 shrink-0 whitespace-nowrap flex items-center gap-1 text-xs font-medium text-destructive hover:bg-destructive/20 bg-destructive/10 border border-destructive/30 rounded-[6px] transition-colors cursor-pointer">
                  <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6h18M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6m5 0V4a1 1 0 011-1h2a1 1 0 011 1v2" /></svg>
                  删除
                </button>
              )}
              <button onClick={() => setShowAddDialog(true)} className="h-8 px-2.5 shrink-0 whitespace-nowrap flex items-center gap-1 text-xs font-medium text-cyan-400 hover:bg-cyan-500/20 bg-cyan-500/10 border border-cyan-500/30 rounded-[6px] transition-colors cursor-pointer" title="新增 Key">
                <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                新增
              </button>
            </div>
          </div>

          {/* Select All Bar */}
          {filteredKeys.length > 0 && viewMode === 'list' && (
              <div className="px-3 py-2 border-b border-sidebar-border flex items-center gap-3">
                <button
                    onClick={toggleSelectAll}
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                        filteredKeys.length > 0 && filteredKeys.every((k) => selectedKeys.has(k.key))
                            ? 'bg-primary border-primary'
                            : 'border-border/80 hover:border-muted-foreground/30'
                    }`}
                >
                  {filteredKeys.length > 0 && filteredKeys.every((k) => selectedKeys.has(k.key)) && (
                      <svg className="w-3 h-3 text-primary-foreground" fill="currentColor" viewBox="0 0 20 20">
                        <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                        />
                      </svg>
                  )}
                </button>
                <span className="text-xs text-muted-foreground">全选</span>
              </div>
          )}

          {/* Key List / Tree */}
          <div className="flex-1 overflow-y-auto">
            {loading && filteredKeys.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground/70 text-sm">加载中...</div>
            ) : filteredKeys.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground/70 text-sm">
                  暂无数据
                  <div className="mt-2 text-xs text-muted-foreground/50">使用 * 查看所有 key</div>
                </div>
            ) : viewMode === 'tree' ? (
                <div className="py-1">
                  {Array.from(filteredTree.values()).sort(compareTreeNodes).map((node) => (
                      <TreeNodeComponent
                          key={node.fullPath}
                          node={node}
                          level={0}
                          expandedNodes={expandedNodes}
                          onToggleExpand={toggleExpand}
                          onSelectKey={handleKeySelect}
                          selectedKey={selectedKey}
                          onToggleSelect={toggleSelect}
                          selectedKeys={selectedKeys}
                      />
                  ))}
                </div>
            ) : (
                <div className="divide-y divide-border/40">
                  {filteredKeys.map((k) => (
                      <div
                          key={k.key}
                          onClick={() => setSelectedKey(k)}
                          className={`w-full px-3 py-2 text-left transition-colors hover:bg-secondary cursor-pointer ${
                              selectedKey?.key === k.key ? 'bg-accent' : ''
                          }`}
                      >
                        <div className="flex items-center gap-3">
                          <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelect(k.key);
                              }}
                              className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${
                                  selectedKeys.has(k.key)
                                      ? 'bg-cyan-500 border-cyan-500'
                                      : 'border-border/80 hover:border-muted-foreground/30'
                              }`}
                          >
                            {selectedKeys.has(k.key) && (
                                <svg className="w-3 h-3 text-slate-900" fill="currentColor" viewBox="0 0 20 20">
                                  <path
                                      fillRule="evenodd"
                                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                      clipRule="evenodd"
                                  />
                                </svg>
                            )}
                          </button>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm text-foreground truncate font-mono">{k.key}</div>
                            <div className="flex items-center gap-2 mt-1">
                        <span
                            className={`px-1.5 py-0.5 text-xs rounded border font-medium ${
                                TYPE_COLORS[k.type] || TYPE_COLORS.none
                            }`}
                        >
                          {k.type.toUpperCase()}
                        </span>
                              {k.ttl > 0 && (
                                  <span className="text-xs text-muted-foreground/70">
                            TTL: {formatTTL(k.ttl)}
                          </span>
                              )}
                              {k.ttl === -1 && <span className="text-xs text-muted-foreground/50">永久</span>}
                            </div>
                          </div>
                        </div>
                      </div>
                  ))}
                </div>
            )}

            {hasMore && (
                <div className="p-3">
                  <button
                      onClick={() => loadMore()}
                      disabled={loading || loadingAll}
                      className="w-full py-2 text-sm text-cyan-400 hover:text-cyan-300 border border-cyan-500/30 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {loading ? '加载中...' : `加载更多 (${pageSize} /条)`}
                  </button>
                </div>
            )}
          </div>
        </div>

        {/* Detail Panel */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {selectedKey ? (
              <KeyDetailPanel
                  key={selectedKey.key}
                  keyInfo={selectedKey}
                  onDeleted={() => {
                    setKeys((prev) => prev.filter((k) => k.key !== selectedKey.key));
                    setSelectedKey(null);
                    toast.success('删除成功');
                  }}
                  onRefresh={loadKeys}
              />
          ) : (
              <div className="flex-1 flex items-center justify-center text-muted-foreground/70">
                <div className="text-center">
                  <svg className="w-16 h-16 mx-auto mb-4 text-muted-foreground/30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 7v10c0 2 1 3 3 3h10c2 0 3-1 3-3V7c0-2-1-3-3-3H7C5 4 4 5 4 7zm0 4h16" />
                  </svg>
                  <p className="text-sm">选择左侧 key 查看详情</p>
                </div>
              </div>
          )}
        </div>

        {/* Add Key Dialog */}
        {showAddDialog && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
              <div className="bg-card border border-border rounded-xl p-6 w-[520px] max-h-[85vh] overflow-y-auto shadow-2xl">
                <h3 className="text-lg font-semibold mb-4 text-foreground">新增 Key</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1.5">Key 名称</label>
                    <input
                        type="text"
                        value={newKey}
                        onChange={(e) => setNewKey(e.target.value)}
                        placeholder="输入 key 名称"
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1.5">数据类型</label>
                    <div className="grid grid-cols-5 gap-2">
                      {['string', 'hash', 'list', 'set', 'zset'].map((type) => (
                          <button
                              key={type}
                              onClick={() => {
                                setNewType(type);
                                // 切换数据类型时清空之前类型已输入的数据
                                setNewValue('');
                                setListItems(['']);
                                setSetItems(['']);
                                setHashItems([{ field: '', value: '' }]);
                                setZsetItems([{ member: '', score: '' }]);
                              }}
                              className={`py-1.5 text-xs font-medium rounded-md border transition-colors uppercase ${
                                  newType === type
                                      ? TYPE_COLORS[type]
                                      : 'border-border text-muted-foreground hover:text-foreground hover:border-border/80'
                              }`}
                          >
                            {type}
                          </button>
                      ))}
                    </div>
                  </div>
                  {/* 值输入 - 不同类型不同 */}
                  {newType === 'string' && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1.5">值</label>
                        <textarea
                            value={newValue}
                            onChange={(e) => setNewValue(e.target.value)}
                            placeholder="输入字符串值"
                            rows={3}
                            className="w-full px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm font-mono focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 resize-y"
                        />
                      </div>
                  )}
                  {newType === 'hash' && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1.5">字段和值</label>
                        <div className="border border-border rounded-lg overflow-hidden">
                          {/* 表头 */}
                          <div className="grid grid-cols-[1fr_1fr_auto] gap-0 px-3 py-2 bg-muted/30 border-b border-border text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
                            <span>字段 (Field)</span>
                            <span>值 (Value)</span>
                            <span className="w-6 text-center">操作</span>
                          </div>
                          {/* 数据行 */}
                          <div className="max-h-52 overflow-y-auto">
                            {hashItems.map((item, index) => (
                                <div
                                    key={index}
                                    className="grid grid-cols-[1fr_1fr_auto] gap-2 px-3 py-2 border-b border-border last:border-b-0 hover:bg-muted/20 items-center"
                                >
                                  <input
                                      type="text"
                                      value={item.field}
                                      onChange={(e) => {
                                        const newItems = [...hashItems];
                                        newItems[index].field = e.target.value;
                                        setHashItems(newItems);
                                      }}
                                      placeholder="字段名"
                                      className="w-full px-2 py-1 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-emerald-500"
                                  />
                                  <input
                                      type="text"
                                      value={item.value}
                                      onChange={(e) => {
                                        const newItems = [...hashItems];
                                        newItems[index].value = e.target.value;
                                        setHashItems(newItems);
                                      }}
                                      placeholder="值"
                                      className="w-full px-2 py-1 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-emerald-500"
                                  />
                                  <button
                                      type="button"
                                      onClick={() => {
                                        if (hashItems.length > 1) {
                                          setHashItems(hashItems.filter((_, i) => i !== index));
                                        }
                                      }}
                                      disabled={hashItems.length <= 1}
                                      className="w-6 h-6 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                      title="删除该行"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </div>
                            ))}
                          </div>
                        </div>
                        {/* 添加行 */}
                        <div className="flex gap-2 mt-2">
                          <input
                              type="text"
                              value={newHashFieldInput}
                              onChange={(e) => setNewHashFieldInput(e.target.value)}
                              placeholder="新字段名"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setHashItems([...hashItems, { field: newHashFieldInput, value: newHashValueInput }]);
                                  setNewHashFieldInput('');
                                  setNewHashValueInput('');
                                }
                              }}
                              className="flex-1 px-2 py-1.5 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-emerald-500"
                          />
                          <input
                              type="text"
                              value={newHashValueInput}
                              onChange={(e) => setNewHashValueInput(e.target.value)}
                              placeholder="新字段值"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setHashItems([...hashItems, { field: newHashFieldInput, value: newHashValueInput }]);
                                  setNewHashFieldInput('');
                                  setNewHashValueInput('');
                                }
                              }}
                              className="flex-1 px-2 py-1.5 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-emerald-500"
                          />
                          <button
                              type="button"
                              onClick={() => {
                                setHashItems([...hashItems, { field: newHashFieldInput, value: newHashValueInput }]);
                                setNewHashFieldInput('');
                                setNewHashValueInput('');
                              }}
                              className="px-3 py-1.5 text-xs text-emerald-400 hover:bg-emerald-500/10 border border-emerald-500/30 rounded-md transition-colors whitespace-nowrap flex items-center gap-1"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                            </svg>
                            添加
                          </button>
                        </div>
                      </div>
                  )}
                  {newType === 'list' && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1.5">列表元素</label>
                        <div className="border border-border rounded-lg overflow-hidden">
                          <div className="grid grid-cols-[32px_1fr_auto] gap-0 px-3 py-2 bg-muted/30 border-b border-border text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
                            <span>#</span>
                            <span>值</span>
                            <span className="w-6 text-center">操作</span>
                          </div>
                          <div className="max-h-52 overflow-y-auto">
                            {listItems.map((item, index) => (
                                <div
                                    key={index}
                                    className="grid grid-cols-[32px_1fr_auto] gap-2 px-3 py-2 border-b border-border last:border-b-0 hover:bg-muted/20 items-center"
                                >
                                  <span className="text-[11px] text-muted-foreground font-mono text-center">{index}</span>
                                  <input
                                      type="text"
                                      value={item}
                                      onChange={(e) => {
                                        const newItems = [...listItems];
                                        newItems[index] = e.target.value;
                                        setListItems(newItems);
                                      }}
                                      placeholder="元素值"
                                      className="w-full px-2 py-1 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-blue-500"
                                  />
                                  <button
                                      type="button"
                                      onClick={() => {
                                        if (listItems.length > 1) {
                                          setListItems(listItems.filter((_, i) => i !== index));
                                        }
                                      }}
                                      disabled={listItems.length <= 1}
                                      className="w-6 h-6 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                      title="删除该行"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-2 mt-2">
                          <input
                              type="text"
                              value={newListInput}
                              onChange={(e) => setNewListInput(e.target.value)}
                              placeholder="新元素的值"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setListItems([...listItems, newListInput]);
                                  setNewListInput('');
                                }
                              }}
                              className="flex-1 px-2 py-1.5 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-blue-500"
                          />
                          <button
                              type="button"
                              onClick={() => {
                                setListItems([...listItems, newListInput]);
                                setNewListInput('');
                              }}
                              className="px-3 py-1.5 text-xs text-blue-400 hover:bg-blue-500/10 border border-blue-500/30 rounded-md transition-colors whitespace-nowrap flex items-center gap-1"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                            </svg>
                            添加
                          </button>
                        </div>
                      </div>
                  )}
                  {newType === 'set' && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1.5">集合成员</label>
                        <div className="border border-border rounded-lg overflow-hidden">
                          <div className="grid grid-cols-[32px_1fr_auto] gap-0 px-3 py-2 bg-muted/30 border-b border-border text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
                            <span>#</span>
                            <span>成员值</span>
                            <span className="w-6 text-center">操作</span>
                          </div>
                          <div className="max-h-52 overflow-y-auto">
                            {setItems.map((item, index) => (
                                <div
                                    key={index}
                                    className="grid grid-cols-[32px_1fr_auto] gap-2 px-3 py-2 border-b border-border last:border-b-0 hover:bg-muted/20 items-center"
                                >
                                  <span className="text-[11px] text-muted-foreground font-mono text-center">{index + 1}</span>
                                  <input
                                      type="text"
                                      value={item}
                                      onChange={(e) => {
                                        const newItems = [...setItems];
                                        newItems[index] = e.target.value;
                                        setSetItems(newItems);
                                      }}
                                      placeholder="成员值"
                                      className="w-full px-2 py-1 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-amber-500"
                                  />
                                  <button
                                      type="button"
                                      onClick={() => {
                                        if (setItems.length > 1) {
                                          setSetItems(setItems.filter((_, i) => i !== index));
                                        }
                                      }}
                                      disabled={setItems.length <= 1}
                                      className="w-6 h-6 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                      title="删除该行"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-2 mt-2">
                          <input
                              type="text"
                              value={newSetInput}
                              onChange={(e) => setNewSetInput(e.target.value)}
                              placeholder="新成员值"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setSetItems([...setItems, newSetInput]);
                                  setNewSetInput('');
                                }
                              }}
                              className="flex-1 px-2 py-1.5 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-amber-500"
                          />
                          <button
                              type="button"
                              onClick={() => {
                                setSetItems([...setItems, newSetInput]);
                                setNewSetInput('');
                              }}
                              className="px-3 py-1.5 text-xs text-amber-400 hover:bg-amber-500/10 border border-amber-500/30 rounded-md transition-colors whitespace-nowrap flex items-center gap-1"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                            </svg>
                            添加
                          </button>
                        </div>
                      </div>
                  )}
                  {newType === 'zset' && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1.5">成员和分数</label>
                        <div className="border border-border rounded-lg overflow-hidden">
                          <div className="grid grid-cols-[32px_1fr_80px_auto] gap-0 px-3 py-2 bg-muted/30 border-b border-border text-[10px] text-muted-foreground font-medium uppercase tracking-wider">
                            <span>#</span>
                            <span>成员值</span>
                            <span className="text-right">分数</span>
                            <span className="w-6 text-center">操作</span>
                          </div>
                          <div className="max-h-52 overflow-y-auto">
                            {zsetItems.map((item, index) => (
                                <div
                                    key={index}
                                    className="grid grid-cols-[32px_1fr_80px_auto] gap-2 px-3 py-2 border-b border-border last:border-b-0 hover:bg-muted/20 items-center"
                                >
                                  <span className="text-[11px] text-muted-foreground font-mono text-center">{index + 1}</span>
                                  <input
                                      type="text"
                                      value={item.member}
                                      onChange={(e) => {
                                        const newItems = [...zsetItems];
                                        newItems[index].member = e.target.value;
                                        setZsetItems(newItems);
                                      }}
                                      placeholder="成员值"
                                      className="w-full px-2 py-1 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-pink-500"
                                  />
                                  <input
                                      type="number"
                                      step="any"
                                      value={item.score}
                                      onChange={(e) => {
                                        const newItems = [...zsetItems];
                                        newItems[index].score = e.target.value;
                                        setZsetItems(newItems);
                                      }}
                                      placeholder="0"
                                      className="w-full px-2 py-1 bg-background border border-border rounded-md text-foreground text-xs font-mono text-right focus:outline-none focus:border-pink-500"
                                  />
                                  <button
                                      type="button"
                                      onClick={() => {
                                        if (zsetItems.length > 1) {
                                          setZsetItems(zsetItems.filter((_, i) => i !== index));
                                        }
                                      }}
                                      disabled={zsetItems.length <= 1}
                                      className="w-6 h-6 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                      title="删除该行"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </div>
                            ))}
                          </div>
                        </div>
                        <div className="grid grid-cols-[1fr_80px_auto] gap-2 mt-2">
                          <input
                              type="text"
                              value={newZsetMemberInput}
                              onChange={(e) => setNewZsetMemberInput(e.target.value)}
                              placeholder="新成员值"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setZsetItems([...zsetItems, { member: newZsetMemberInput, score: newZsetScoreInput }]);
                                  setNewZsetMemberInput('');
                                  setNewZsetScoreInput('');
                                }
                              }}
                              className="px-2 py-1.5 bg-background border border-border rounded-md text-foreground text-xs font-mono focus:outline-none focus:border-pink-500"
                          />
                          <input
                              type="number"
                              step="any"
                              value={newZsetScoreInput}
                              onChange={(e) => setNewZsetScoreInput(e.target.value)}
                              placeholder="分数"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setZsetItems([...zsetItems, { member: newZsetMemberInput, score: newZsetScoreInput }]);
                                  setNewZsetMemberInput('');
                                  setNewZsetScoreInput('');
                                }
                              }}
                              className="px-2 py-1.5 bg-background border border-border rounded-md text-foreground text-xs font-mono text-right focus:outline-none focus:border-pink-500"
                          />
                          <button
                              type="button"
                              onClick={() => {
                                setZsetItems([...zsetItems, { member: newZsetMemberInput, score: newZsetScoreInput }]);
                                setNewZsetMemberInput('');
                                setNewZsetScoreInput('');
                              }}
                              className="px-3 py-1.5 text-xs text-pink-400 hover:bg-pink-500/10 border border-pink-500/30 rounded-md transition-colors whitespace-nowrap flex items-center gap-1"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                            </svg>
                            添加
                          </button>
                        </div>
                      </div>
                  )}

                  {/* TTL 设置 */}
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1.5">过期时间（TTL）</label>
                    <div className="flex gap-1 mb-2">
                      {[
                        { value: 'none', label: '无' },
                        { value: 'seconds', label: '秒数' },
                        { value: 'datetime', label: '指定时间' },
                      ].map((opt) => (
                          <button
                              key={opt.value}
                              type="button"
                              onClick={() => setNewTtlMode(opt.value as 'none' | 'seconds' | 'datetime')}
                              className={`flex-1 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                                  newTtlMode === opt.value
                                      ? 'bg-cyan-500 text-white border-cyan-500'
                                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                              }`}
                          >
                            {opt.label}
                          </button>
                      ))}
                    </div>
                    {newTtlMode === 'seconds' && (
                        <input
                            type="number"
                            value={newTtl}
                            onChange={(e) => setNewTtl(e.target.value)}
                            placeholder="3600"
                            min="1"
                            className="w-full px-3 py-2 bg-background border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                        />
                    )}
                    {newTtlMode === 'datetime' && (
                        <TtlDateTimePicker value={newTtlDate} onChange={setNewTtlDate} />
                    )}
                  </div>
                </div>
                <div className="flex justify-end gap-2 mt-6">
                  <button
                      onClick={() => setShowAddDialog(false)}
                      className="px-4 py-2 text-sm font-medium text-secondary-foreground hover:text-foreground bg-accent hover:bg-accent/80 rounded-lg transition-colors"
                  >
                    取消
                  </button>
                  <button
                      onClick={handleAddKey}
                      disabled={addingKey || !newKey.trim()}
                      className="px-4 py-2 text-sm font-medium text-white bg-cyan-500 hover:bg-cyan-700 border-cyan-500 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {addingKey ? '添加中...' : '确定添加'}
                  </button>
                </div>
              </div>
            </div>
        )}

        {/* 删除确认弹窗 */}
        <AlertDialog open={showDeleteDialog} onOpenChange={(open) => { if (!open) { setShowDeleteDialog(false); setDeleteTarget(null); } }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>确认删除</AlertDialogTitle>
              <AlertDialogDescription>
                {deleteTarget?.type === 'batch'
                    ? `确定删除选中的 ${deleteTarget.count} 个 key 吗？此操作不可撤销。`
                    : `确定删除 key "${deleteTarget?.key}" 吗？此操作不可撤销。`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction onClick={confirmDelete} className="bg-red-500 hover:bg-red-600 text-white">
                确认删除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

      </div>
  );
}

// 树节点组件
function TreeNodeComponent({
                             node,
                             level,
                             expandedNodes,
                             onToggleExpand,
                             onSelectKey,
                             selectedKey,
                             onToggleSelect,
                             selectedKeys,
                           }: {
  node: TreeNode;
  level: number;
  expandedNodes: Set<string>;
  onToggleExpand: (path: string) => void;
  onSelectKey: (key: KeyItem) => void;
  selectedKey: KeyItem | null;
  onToggleSelect: (key: string) => void;
  selectedKeys: Set<string>;
}) {
  const hasChildren = node.children && node.children.size > 0;
  const isExpanded = expandedNodes.has(node.fullPath);
  const isLeaf = !!node.key;

  const handleClick = () => {
    if (hasChildren) {
      onToggleExpand(node.fullPath);
    }
    if (isLeaf && node.key) {
      onSelectKey(node.key);
    }
  };

  return (
      <div>
        <div
            onClick={handleClick}
            className={`flex items-center gap-1 px-2 py-1.5 cursor-pointer transition-colors hover:bg-secondary ${
                isLeaf && selectedKey?.key === node.key ? 'bg-accent' : ''
            }`}
            style={{ paddingLeft: `${level * 16 + 8}px` }}
        >
          {/* 展开/收起图标 */}
          <div className="w-4 flex-shrink-0 flex items-center justify-center">
            {hasChildren ? (
                <svg
                    className={`w-3 h-3 text-muted-foreground/70 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
            ) : (
                <span className="w-3 h-3 flex-shrink-0" />
            )}
          </div>

          {/* 复选框（仅叶子节点） */}
          <div className="w-4 flex-shrink-0">
            {isLeaf ? (
                <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (node.key) onToggleSelect(node.key.key);
                    }}
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                        selectedKeys.has(node.key?.key || '')
                            ? 'bg-cyan-500 border-cyan-500'
                            : 'border-border/80 hover:border-muted-foreground/30'
                    }`}
                >
                  {selectedKeys.has(node.key?.key || '') && (
                      <svg className="w-3 h-3 text-slate-900" fill="currentColor" viewBox="0 0 20 20">
                        <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                        />
                      </svg>
                  )}
                </button>
            ) : (
                <span className="w-4 h-4 flex-shrink-0" />
            )}
          </div>

          {/* 文件夹/文件图标 */}
          <div className="flex-shrink-0">
            {hasChildren ? (
                <svg
                    className={`w-4 h-4 ${isExpanded ? 'text-amber-400' : 'text-amber-500/70'}`}
                    fill="currentColor"
                    viewBox="0 0 20 20"
                >
                  {isExpanded ? (
                      <path fillRule="evenodd" d="M2 6a2 2 0 012-2h4l2 2h6a2 2 0 012 2v1H4a2 2 0 01-2-2V6zm0 3v5a2 2 0 002 2h12a2 2 0 01-2 2H4a2 2 0 01-2-2V9z" clipRule="evenodd" />
                  ) : (
                      <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
                  )}
                </svg>
            ) : (
                <svg className="w-4 h-4 text-muted-foreground/70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
            )}
          </div>

          {/* 名称 */}
          <div className="flex-1 min-w-0">
            <div className={`text-sm truncate ${isLeaf ? 'text-foreground font-mono' : 'text-foreground/80'}`}>
              {node.name}
            </div>
          </div>

          {/* 类型标签/数量 */}
          {isLeaf && node.key ? (
              <span
                  className={`px-1.5 py-0.5 text-xs rounded border font-medium flex-shrink-0 ${
                      TYPE_COLORS[node.key.type] || TYPE_COLORS.none
                  }`}
              >
            {node.key.type.toUpperCase()}
          </span>
          ) : hasChildren ? (
              <span className="text-xs text-muted-foreground/50 flex-shrink-0">
            {node.count}
          </span>
          ) : null}
        </div>

        {/* 子节点 */}
        {hasChildren && isExpanded && (
            <div>
              {Array.from(node.children!.values()).sort(compareTreeNodes).map((child) => (
                  <TreeNodeComponent
                      key={child.fullPath}
                      node={child}
                      level={level + 1}
                      expandedNodes={expandedNodes}
                      onToggleExpand={onToggleExpand}
                      onSelectKey={onSelectKey}
                      selectedKey={selectedKey}
                      onToggleSelect={onToggleSelect}
                      selectedKeys={selectedKeys}
                  />
              ))}
            </div>
        )}
      </div>
  );
}

// 树节点排序：按名称字母顺序（不区分大小写，数字按自然顺序，如 item2 在 item10 之前）
function compareTreeNodes(a: TreeNode, b: TreeNode): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

// 构建树形结构
function buildTree(keys: KeyItem[]): Map<string, TreeNode> {
  const root = new Map<string, TreeNode>();

  for (const keyItem of keys) {
    const parts = keyItem.key.split(':');
    let currentMap = root;
    let currentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      const fullPath = currentPath ? `${currentPath}:${part}` : part;

      if (!currentMap.has(part)) {
        currentMap.set(part, {
          name: part,
          fullPath,
          count: 0,
        });
      }

      const node = currentMap.get(part)!;
      node.count++;

      if (isLast) {
        node.key = keyItem;
      } else {
        if (!node.children) {
          node.children = new Map();
        }
        currentMap = node.children;
        currentPath = fullPath;
      }
    }
  }

  return root;
}

// 把搜索词转成大小写不敏感的 glob 模式：
// 每个 ASCII 字母变成 [小写大写] 字符集，如 c -> [cC]，从而匹配 CODE / code / Code。
// 同时对 glob 元字符（* ? [ ] \）做转义，避免用户输入被当作通配符。
function toCaseInsensitiveGlob(input: string): string {
  let result = '';
  for (const ch of input) {
    if (/[a-zA-Z]/.test(ch)) {
      result += `[${ch.toLowerCase()}${ch.toUpperCase()}]`;
    } else if (/[*?[\]\\]/.test(ch)) {
      result += `\\${ch}`;
    } else {
      result += ch;
    }
  }
  return result;
}

function formatTTL(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}
