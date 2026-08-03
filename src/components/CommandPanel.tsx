import { useState, useEffect, useRef } from 'react';
import { useConnection } from '@/contexts/ConnectionContext';
import { redisApi } from '@/lib/ipc';
import { storage } from '@/lib/storage';

interface CommandHistoryItem {
  id: string;
  command: string;
  result: string;
  success: boolean;
  executionTime: number;
  timestamp: number;
}

const HISTORY_KEY = 'redis_command_history';
const MAX_HISTORY = 50;

const COMMAND_SUGGESTIONS = [
  'SET key value',
  'GET key',
  'DEL key',
  'EXISTS key',
  'KEYS pattern',
  'SCAN cursor',
  'TYPE key',
  'TTL key',
  'EXPIRE key seconds',
  'PERSIST key',
  'RENAME key newkey',
  'HSET key field value',
  'HGET key field',
  'HGETALL key',
  'HDEL key field',
  'HKEYS key',
  'HVALS key',
  'HLEN key',
  'LPUSH key value',
  'RPUSH key value',
  'LPOP key',
  'RPOP key',
  'LRANGE key start stop',
  'LLEN key',
  'LINDEX key index',
  'LSET key index value',
  'SADD key member',
  'SMEMBERS key',
  'SREM key member',
  'SCARD key',
  'SISMEMBER key member',
  'ZADD key score member',
  'ZRANGE key start stop',
  'ZREM key member',
  'ZCARD key',
  'ZSCORE key member',
  'INCR key',
  'DECR key',
  'INCRBY key increment',
  'DECRBY key decrement',
  'APPEND key value',
  'STRLEN key',
  'PING',
  'INFO',
  'DBSIZE',
  'CLIENT LIST',
];

export function CommandPanel() {
  const { currentConnection } = useConnection();
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<CommandHistoryItem[]>([]);
  const [executing, setExecuting] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [selectedSuggestion, setSelectedSuggestion] = useState(0);
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load history from storage
  useEffect(() => {
    const load = async () => {
      const saved = await storage.getJSON<CommandHistoryItem[]>(HISTORY_KEY);
      if (saved) {
        setHistory(saved);
      }
    };
    load();
  }, []);

  // Scroll to bottom on history change
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [history]);

  const saveHistory = (items: CommandHistoryItem[]) => {
    const trimmed = items.slice(-MAX_HISTORY);
    setHistory(trimmed);
    storage.setJSON(HISTORY_KEY, trimmed).catch(() => {});
  };

  const handleExecute = async () => {
    if (!currentConnection || !command.trim() || executing) return;

    const cmd = command.trim();
    setExecuting(true);
    setHistoryIndex(-1);
    setShowSuggestions(false);

    const startTime = Date.now();

    try {
      const res = await redisApi.executeCommand(currentConnection.id, cmd);
      // 后端 ApiResponse：成功时 data={result,type}；失败时 data=null、message=错误。
      // 之前无视 success 字段，错误命令会显示空白。
      const ok = res.success === true;
      const result = ok ? (res.data?.result ?? '') : (res.message || '执行失败');
      const item: CommandHistoryItem = {
        id: Date.now().toString(),
        command: cmd,
        result,
        success: ok,
        executionTime: Date.now() - startTime,
        timestamp: startTime,
      };
      saveHistory([...history, item]);
    } catch (err) {
      const item: CommandHistoryItem = {
        id: Date.now().toString(),
        command: cmd,
        result: (err as Error).message,
        success: false,
        executionTime: Date.now() - startTime,
        timestamp: startTime,
      };
      saveHistory([...history, item]);
    } finally {
      setExecuting(false);
      setCommand('');
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (showSuggestions && suggestions.length > 0) {
        setCommand(suggestions[selectedSuggestion]);
        setShowSuggestions(false);
      } else {
        handleExecute();
      }
      return;
    }

    // Arrow up - browse history
    if (e.key === 'ArrowUp' && !showSuggestions) {
      e.preventDefault();
      if (history.length > 0) {
        const newIndex = historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
        setHistoryIndex(newIndex);
        setCommand(history[newIndex].command);
      }
      return;
    }

    // Arrow down - browse history
    if (e.key === 'ArrowDown' && !showSuggestions) {
      e.preventDefault();
      if (historyIndex !== -1) {
        const newIndex = historyIndex + 1;
        if (newIndex >= history.length) {
          setHistoryIndex(-1);
          setCommand('');
        } else {
          setHistoryIndex(newIndex);
          setCommand(history[newIndex].command);
        }
      }
      return;
    }

    // Suggestion navigation
    if (showSuggestions && suggestions.length > 0) {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedSuggestion((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedSuggestion((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === 'Escape') {
        setShowSuggestions(false);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        setCommand(suggestions[selectedSuggestion]);
        setShowSuggestions(false);
        return;
      }
    }

    // Ctrl+L clear
    if (e.ctrlKey && e.key === 'l') {
      e.preventDefault();
      clearHistory();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setCommand(value);
    setHistoryIndex(-1);

    if (value.trim()) {
      const filtered = COMMAND_SUGGESTIONS.filter((cmd) =>
        cmd.toLowerCase().startsWith(value.toLowerCase()),
      ).slice(0, 10);
      if (filtered.length > 0 && filtered[0].toLowerCase() !== value.toLowerCase()) {
        setSuggestions(filtered);
        setSelectedSuggestion(0);
        setShowSuggestions(true);
      } else {
        setShowSuggestions(false);
      }
    } else {
      setShowSuggestions(false);
    }
  };

  const clearHistory = () => {
    setHistory([]);
    storage.remove(HISTORY_KEY).catch(() => {});
  };

  const formatTime = (timestamp: number) => {
    const d = new Date(timestamp);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
  };

  return (
    <div className="h-full flex flex-col bg-muted/30">
      {/* Toolbar */}
      <div className="px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex gap-1.5">
            <div className="w-3 h-3 rounded-full bg-red-500" />
            <div className="w-3 h-3 rounded-full bg-yellow-500" />
            <div className="w-3 h-3 rounded-full bg-green-500" />
          </div>
          <span className="text-base text-muted-foreground font-mono">
            {currentConnection?.name} - Redis CLI
          </span>
        </div>
        <button
          onClick={clearHistory}
          className="text-xs text-muted-foreground/70 hover:text-foreground/80 transition-colors"
        >
          清空 (Ctrl+L)
        </button>
      </div>

      {/* Output */}
      <div ref={outputRef} className="flex-1 overflow-y-auto p-4 font-mono text-base">
        <div className="text-muted-foreground/70 mb-4">
          {/* Welcome message */}
          <pre className="text-primary mb-2">
{`  ____          _ _      __  __                                   
 |  _ \\ ___  __| (_)___ |  \\/  | __ _ _ __   __ _  __ _  ___ _ __ 
 | |_) / _ \\/ _\` | / __|| |\\/| |/ _\` | '_ \\ / _\` |/ _\` |/ _ \\ '__|
 |  _ <  __/ (_| | \\__ \\| |  | | (_| | | | | (_| | (_| |  __/ |   
 |_| \\_\\___|\\__,_|_|___/|_|  |_|\\__,_|_| |_|\\__,_|\\__, |\\___|_|   
                                                  |___/            `}
          </pre>
          <p>Redis Manager CLI v1.0</p>
          <p>输入 Redis 命令开始执行，或选择下方建议</p>
          <p className="text-xs mt-1">快捷键: ↑↓ 浏览历史 · Tab 自动补全 · Ctrl+L 清屏</p>
        </div>

        {history.map((item) => (
          <div key={item.id} className="mb-4">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground/50">{formatTime(item.timestamp)}</span>
              <span className="text-primary">{'>'}</span>
              <span className="text-foreground/90">{item.command}</span>
              <span className="text-xs text-muted-foreground/50 ml-auto">{item.executionTime}ms</span>
            </div>
            <pre
              className={`mt-1 pl-6 whitespace-pre-wrap break-all ${
                item.success ? 'text-foreground/80' : 'text-destructive'
              }`}
            >
              {item.result}
            </pre>
          </div>
        ))}

        {executing && (
          <div className="flex items-center gap-2">
            <span className="text-primary">{'>'}</span>
            <span className="text-muted-foreground">执行中...</span>
            <div className="ml-2 flex gap-1">
              <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <div className="relative p-4">
        <div className="flex items-center gap-3 bg-secondary border border-border rounded-lg px-4 py-3 focus-within:border-cyan-500 focus-within:ring-1 focus-within:ring-cyan-500 transition-colors">
          <span className="text-primary font-mono text-sm">{'>'}</span>
          <input
            ref={inputRef}
            type="text"
            value={command}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="输入 Redis 命令..."
            className="flex-1 bg-transparent text-foreground font-mono text-sm focus:outline-none placeholder:text-muted-foreground/50"
            autoFocus
            spellCheck={false}
            autoComplete="off"
          />
          <button
            onClick={handleExecute}
            disabled={!command.trim() || executing}
            className="px-4 py-1.5 text-xs font-medium text-primary-foreground bg-primary hover:bg-primary/90 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            执行
          </button>
        </div>

        {/* Suggestions */}
        {showSuggestions && suggestions.length > 0 && (
          <div className="absolute bottom-full left-4 right-4 mb-2 bg-card border border-border rounded-lg shadow-2xl overflow-hidden max-h-60 overflow-y-auto z-10">
            {suggestions.map((suggestion, index) => (
              <button
                key={suggestion}
                onClick={() => {
                  setCommand(suggestion);
                  setShowSuggestions(false);
                  inputRef.current?.focus();
                }}
                className={`w-full px-4 py-2 text-left text-sm font-mono transition-colors ${
                  index === selectedSuggestion
                    ? 'bg-primary/20 text-primary'
                    : 'text-foreground/80 hover:bg-accent'
                }`}
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
