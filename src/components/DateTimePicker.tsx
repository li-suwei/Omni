import { useState, useEffect, useRef, useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

// 自定义日期时间选择器：原生 <input type="datetime-local"> 的日历弹窗由浏览器渲染，
// 颜色无法用 CSS 改（accent-color 只能调高亮），整体灰底与主题不搭。
// 这里用项目已有原语（Select）+ 手写日历网格做一个 cyan 主题的选择器。
//
// value 格式与 datetime-local 一致：YYYY-MM-DDTHH:mm:ss（本地时间），
// 这样上层 new Date(value).getTime() 解析逻辑不用改。

const WEEKS = ['一', '二', '三', '四', '五', '六', '日'];

function pad(n: number) { return String(n).padStart(2, '0'); }

function parseValue(v: string): { y: number; m: number; d: number; h: number; mi: number; s: number } | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (!m) return null;
  return { y: +m[1], m: +m[2] - 1, d: +m[3], h: +m[4], mi: +m[5], s: m[6] ? +m[6] : 0 };
}

function fmt(y: number, m: number, d: number, h: number, mi: number, s: number): string {
  return `${y}-${pad(m + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}`;
}

function fmtDisplay(v: string): string {
  const p = parseValue(v);
  if (!p) return '';
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

// 周一为首列：把 JS getDay()(周日=0) 映射到 周一=0..周日=6
function colOfWeek(dow: number): number {
  return (dow + 6) % 7;
}

export function DateTimePicker({
  value,
  onChange,
  placeholder = '选择时间',
  className = '',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const parsed = parseValue(value);
  // 视图月份：独立状态，默认指向当前 value 或今天
  const [view, setView] = useState(() => {
    const p = parseValue(value);
    const now = new Date();
    return { y: p?.y ?? now.getFullYear(), m: p?.m ?? now.getMonth() };
  });

  // 打开时把视图月份对齐到当前 value（若有）
  useEffect(() => {
    if (!open) return;
    const p = parseValue(value);
    if (p) setView({ y: p.y, m: p.m });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // 外部点击关闭
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current && rootRef.current.contains(t)) return;
      // 时/分/秒的 shadcn Select 下拉是 Radix portal，渲染在 rootRef 之外，
      // 点选项时不能误判为“外部点击”而关闭整个选择器。
      const el = t as Element;
      if (el.closest?.('[data-radix-popper-content-wrapper]') || el.closest?.('[role="listbox"]')) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const today = new Date();
  const ty = today.getFullYear(), tm = today.getMonth(), td = today.getDate();

  const cells = useMemo(() => {
    const dim = daysInMonth(view.y, view.m);
    const firstCol = colOfWeek(new Date(view.y, view.m, 1).getDay());
    const arr: (number | null)[] = [];
    for (let i = 0; i < firstCol; i++) arr.push(null);
    for (let d = 1; d <= dim; d++) arr.push(d);
    while (arr.length % 7 !== 0) arr.push(null);
    return arr;
  }, [view]);

  const setPart = (y: number, m: number, d: number, h: number, mi: number, s: number) => {
    onChange(fmt(y, m, d, h, mi, s));
  };

  const pickDay = (d: number) => {
    const p = parsed ?? { y: view.y, m: view.m, d, h: 0, mi: 0, s: 0 };
    setPart(view.y, view.m, d, p.h, p.mi, p.s);
  };

  const shiftMonth = (delta: number) => {
    setView(v => {
      let y = v.y, m = v.m + delta;
      if (m < 0) { m = 11; y -= 1; }
      if (m > 11) { m = 0; y += 1; }
      return { y, m };
    });
  };

  const clear = () => { onChange(''); setOpen(false); };

  const h = parsed?.h ?? 0, mi = parsed?.mi ?? 0, s = parsed?.s ?? 0;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`h-9 w-full min-w-0 flex items-center gap-2 rounded-md border border-input bg-transparent dark:bg-input/30 px-3 text-sm shadow-xs outline-none transition-[color,box-shadow] ${parsed ? 'text-foreground' : 'text-muted-foreground'} ${open ? 'border-cyan-400/60 ring-2 ring-cyan-500/25' : 'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]'}`}
      >
        <Calendar className="w-4 h-4 text-cyan-400/80 shrink-0" />
        <span className="flex-1 text-left truncate tabular-nums">{parsed ? fmtDisplay(value) : placeholder}</span>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 left-0 w-[280px] rounded-lg border border-border bg-popover shadow-lg p-3">
          {/* 月份导航 */}
          <div className="flex items-center justify-between mb-2">
            <button onClick={() => shiftMonth(-1)} className="w-7 h-7 grid place-items-center rounded-md hover:bg-accent text-muted-foreground hover:text-foreground">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-foreground tabular-nums">{view.y} 年 {view.m + 1} 月</span>
            <button onClick={() => shiftMonth(1)} className="w-7 h-7 grid place-items-center rounded-md hover:bg-accent text-muted-foreground hover:text-foreground">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {/* 周头 */}
          <div className="grid grid-cols-7 mb-1">
            {WEEKS.map(w => (
              <div key={w} className="h-7 grid place-items-center text-[11px] text-muted-foreground/60">{w}</div>
            ))}
          </div>
          {/* 日期格 */}
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((d, i) => {
              if (d === null) return <div key={i} />;
              const isSel = parsed && parsed.y === view.y && parsed.m === view.m && parsed.d === d;
              const isToday = view.y === ty && view.m === tm && d === td;
              return (
                <button
                  key={i}
                  onClick={() => pickDay(d)}
                  className={`h-7 w-7 grid place-items-center rounded-md text-sm tabular-nums transition-colors ${
                    isSel
                      ? 'bg-cyan-500 text-white font-semibold'
                      : isToday
                        ? 'ring-1 ring-cyan-400/60 text-cyan-300 hover:bg-cyan-500/15'
                        : 'text-foreground/80 hover:bg-accent hover:text-foreground'
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>
          {/* 时间选择 */}
          <div className="mt-3 pt-3 border-t border-border flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground/70 shrink-0">时间</span>
            <Select value={String(h)} onValueChange={v => setPart(parsed?.y ?? ty, parsed?.m ?? tm, parsed?.d ?? td, +v, mi, s)}>
              <SelectTrigger className="h-8 flex-1 min-w-0 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" className="max-h-56">
                {Array.from({ length: 24 }, (_, i) => <SelectItem key={i} value={String(i)}>{pad(i)}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="text-muted-foreground/50 text-xs">:</span>
            <Select value={String(mi)} onValueChange={v => setPart(parsed?.y ?? ty, parsed?.m ?? tm, parsed?.d ?? td, h, +v, s)}>
              <SelectTrigger className="h-8 flex-1 min-w-0 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" className="max-h-56">
                {Array.from({ length: 60 }, (_, i) => <SelectItem key={i} value={String(i)}>{pad(i)}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="text-muted-foreground/50 text-xs">:</span>
            <Select value={String(s)} onValueChange={v => setPart(parsed?.y ?? ty, parsed?.m ?? tm, parsed?.d ?? td, h, mi, +v)}>
              <SelectTrigger className="h-8 flex-1 min-w-0 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" className="max-h-56">
                {Array.from({ length: 60 }, (_, i) => <SelectItem key={i} value={String(i)}>{pad(i)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* 底部操作 */}
          <div className="mt-3 flex items-center justify-between">
            <button onClick={clear} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-accent">
              <X className="w-3 h-3" />清空
            </button>
            <button onClick={() => setOpen(false)} className="text-xs px-3 py-1 rounded-md bg-cyan-500 text-white hover:bg-cyan-400 transition-colors">
              确定
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
