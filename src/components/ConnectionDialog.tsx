import { useState } from 'react';
import { useConnection, type SavedConnection } from '@/contexts/ConnectionContext';
import { redisApi } from '@/lib/ipc';
import { toast } from 'sonner';

interface ConnectionDialogProps {
  editingConnection: SavedConnection | null;
  onClose: () => void;
}

export function ConnectionDialog({ editingConnection, onClose }: ConnectionDialogProps) {
  const { saveConnection, setCurrentConnection, updateLastUsed } = useConnection();

  const [form, setForm] = useState({
    name: editingConnection?.name || '',
    host: editingConnection?.host || 'localhost',
    port: editingConnection?.port || 6379,
    password: editingConnection?.password || '',
    username: '',
    dbIndex: editingConnection?.dbIndex ?? 0,
    sslEnabled: editingConnection?.sslEnabled || false,
  });

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const handleChange = (field: string, value: string | number | boolean) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const config = {
        id: editingConnection?.id || 'test',
        host: form.host,
        port: Number(form.port),
        password: form.password || undefined,
        sslEnabled: form.sslEnabled,
      };
      const result = await redisApi.testConnection(config);
      setTestResult({ success: result.success, message: result.message || (result.success ? '连接成功' : '连接失败') });
    } catch (err) {
      setTestResult({ success: false, message: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('请输入连接名称');
      return;
    }
    if (!form.host.trim()) {
      toast.error('请输入主机地址');
      return;
    }

    setSaving(true);
    try {
      const conn: SavedConnection = {
        id: editingConnection?.id || `conn_${Date.now()}`,
        name: form.name.trim(),
        host: form.host.trim(),
        port: Number(form.port),
        password: form.password || undefined,
        dbIndex: Number(form.dbIndex),
        sslEnabled: form.sslEnabled,
        createdAt: editingConnection?.createdAt || Date.now(),
        lastUsedAt: Date.now(),
      };

      // 三个调用都是异步写库，必须按顺序 await：否则 updateLastUsed 可能在
      // saveConnection 插入之前执行（UPDATE 命中 0 行），且 onClose 会抢在写入前关闭弹窗。
      await saveConnection(conn);
      await setCurrentConnection(conn);
      await updateLastUsed(conn.id);
      toast.success(editingConnection ? `连接「${conn.name}」已更新` : `连接「${conn.name}」已保存`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md bg-card rounded-xl border border-border shadow-2xl">
        {/* Header */}
        <div className="px-6 py-2 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">
            {editingConnection ? '编辑连接' : '新建连接'}
          </h2>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Form */}
        <div className="px-6 py-3 space-y-3 max-h-[70vh] overflow-y-auto">
          <Field label="连接名称" required>
            <input
              type="text"
              value={form.name}
              onChange={(e) => handleChange('name', e.target.value)}
              placeholder="My Redis"
              className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors"
            />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="主机地址" required>
              <input
                type="text"
                value={form.host}
                onChange={(e) => handleChange('host', e.target.value)}
                placeholder="localhost"
                className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors font-mono"
              />
            </Field>
            <Field label="端口" required>
              <input
                type="number"
                value={form.port}
                onChange={(e) => handleChange('port', Number(e.target.value))}
                className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors font-mono"
              />
            </Field>
          </div>

          <Field label="用户名">
            <input
              type="text"
              value={form.username}
              onChange={(e) => handleChange('username', e.target.value)}
              placeholder="默认：default"
              className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors font-mono"
            />
          </Field>

          <Field label="密码">
            <input
              type="password"
              value={form.password}
              onChange={(e) => handleChange('password', e.target.value)}
              placeholder="可选"
              className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors font-mono"
            />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="数据库">
              <input
                type="number"
                min="0"
                max="15"
                value={form.dbIndex}
                onChange={(e) => handleChange('dbIndex', Number(e.target.value))}
                className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-foreground text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-colors font-mono"
              />
            </Field>
            <Field label="TLS 加密">
              <div className="h-10 flex items-center">
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.sslEnabled}
                  onClick={() => handleChange('sslEnabled', !form.sslEnabled)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    form.sslEnabled ? 'bg-cyan-500' : 'bg-muted'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      form.sslEnabled ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </Field>
          </div>

          {/* Test Result */}
          {testResult && (
            <div
              className={`px-3 py-2 rounded-lg text-sm ${
                testResult.success
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-red-500/10 text-red-400 border border-red-500/20'
              }`}
            >
              {testResult.success ? '✓ ' : '✗ '}
              {testResult.message}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-2 flex items-center justify-between">
          <button
            onClick={handleTest}
            disabled={testing}
            className="px-4 py-2 text-sm font-medium text-cyan-400 hover:text-cyan-300 border border-cyan-500/30 hover:border-cyan-500/50 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {testing ? '测试中...' : '测试连接'}
          </button>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-secondary-foreground hover:text-foreground bg-accent hover:bg-accent/80 rounded-lg transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-primary-foreground bg-primary hover:bg-primary/90 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? '保存中...' : '保存连接'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-foreground mb-1.5">
        {label}
        {required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}
