import { useEffect, useRef, useState } from 'react';

// ============ 导出辅助 ============
export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDatetimeLocal(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function dateFromDatetime(s: string): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return '已过期';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d} 天`);
  if (h) parts.push(`${h} 小时`);
  if (m && !d) parts.push(`${m} 分钟`);
  return parts.length ? parts.join(' ') : `${seconds} 秒`;
}

function startOfDay(d: Date): Date {
  const x = new Date(d); x.setHours(0, 0, 0, 0); return x;
}

interface CalCell {
  date: Date;
  isToday: boolean;
  isPast: boolean;
  isSelected: boolean;
}

function buildMonthCells(view: Date, selected: Date): (CalCell | null)[] {
  const year = view.getFullYear();
  const month = view.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = startOfDay(new Date());
  const selDay = startOfDay(selected);
  const cells: (CalCell | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let dd = 1; dd <= daysInMonth; dd++) {
    const date = new Date(year, month, dd);
    const day = startOfDay(date);
    cells.push({
      date,
      isToday: day.getTime() === today.getTime(),
      isPast: day.getTime() < today.getTime(),
      isSelected: day.getTime() === selDay.getTime(),
    });
  }
  return cells;
}

// ============ 时/分/秒 滚轮列 ============
function TimeColumn({ label, max, value, onChange }: { label: string; max: number; value: number; onChange: (n: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-v="${value}"]`);
    el?.scrollIntoView({ block: 'center' });
  }, [value]);
  return (
    <div className="flex-1">
      <div className="text-[11px] text-muted-foreground/70 text-center mb-1">{label}</div>
      <div
        ref={ref}
        className="h-20 overflow-y-auto snap-y snap-mandatory rounded-md border border-border bg-secondary/40 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {Array.from({ length: max + 1 }, (_, i) => i).map((i) => (
          <button
            key={i}
            type="button"
            data-v={i}
            onClick={() => onChange(i)}
            className={`snap-center block w-full text-center py-0.5 text-[12px] font-mono rounded transition-colors ${
              i === value
                ? 'bg-cyan-400 text-cyan-950 font-semibold'
                : 'text-muted-foreground hover:text-foreground hover:bg-accent'
            }`}
          >
            {pad2(i)}
          </button>
        ))}
      </div>
    </div>
  );
}

// ============ 主组件 ============
interface Props {
  /** ISO 串 YYYY-MM-DDTHH:MM:SS，空串视为未设置 */
  value: string;
  onChange: (iso: string) => void;
  /** 是否显示快捷预设 */
  presets?: boolean;
}

export function TtlDateTimePicker({ value, onChange, presets = true }: Props) {
  const initial = dateFromDatetime(value) ?? (() => { const d = new Date(Date.now() + 86400000); d.setSeconds(0, 0); return d; })();
  const [viewMonth, setViewMonth] = useState<Date>(() => { const d = new Date(initial); d.setDate(1); return d; });

  // value 为空时，挂载即回填一个默认值（now+1天），保证父组件保存时有有效值
  useEffect(() => {
    if (!dateFromDatetime(value)) {
      const d = new Date(Date.now() + 86400000); d.setSeconds(0, 0);
      onChange(formatDatetimeLocal(d));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cur = dateFromDatetime(value) ?? initial;

  const setDateTime = (next: Date) => {
    next.setSeconds(next.getSeconds(), 0);
    onChange(formatDatetimeLocal(next));
  };
  const pickDay = (date: Date) => {
    const next = new Date(date);
    next.setHours(cur.getHours(), cur.getMinutes(), cur.getSeconds());
    setDateTime(next);
  };
  const setHms = (h: number, m: number, s: number) => {
    const next = new Date(cur);
    next.setHours(h, m, s);
    setDateTime(next);
  };
  const applyPreset = (addSeconds: number) => {
    const next = new Date(Date.now() + addSeconds * 1000); next.setSeconds(0, 0);
    const vm = new Date(next); vm.setDate(1); setViewMonth(vm);
    onChange(formatDatetimeLocal(next));
  };
  const shiftMonth = (delta: number) => {
    const vm = new Date(viewMonth); vm.setMonth(vm.getMonth() + delta); setViewMonth(vm);
  };
  const pickToday = () => {
    const next = new Date();
    next.setHours(cur.getHours(), cur.getMinutes(), cur.getSeconds());
    setDateTime(next);
    const vm = new Date(next); vm.setDate(1); setViewMonth(vm);
  };

  const diff = Math.max(0, Math.floor((cur.getTime() - Date.now()) / 1000));

  return (
    <div className="space-y-2">
      {presets && (
        <div className="flex flex-wrap gap-1.5">
          {([['1 小时', 3600], ['1 天', 86400], ['7 天', 604800], ['30 天', 2592000], ['90 天', 7776000]] as const).map(([label, secs]) => (
            <button
              key={label}
              type="button"
              onClick={() => applyPreset(secs)}
              className="px-3 py-1 text-xs text-muted-foreground bg-secondary border border-border rounded-full cursor-pointer hover:text-cyan-400 hover:border-cyan-400 hover:bg-cyan-500/10 transition-colors"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* 日历 */}
      <div className="bg-secondary border border-border rounded-lg p-2.5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="w-7 h-7 grid place-items-center border border-border text-muted-foreground rounded-md hover:text-foreground hover:bg-accent transition-colors cursor-pointer text-[13px]"
            >‹</button>
            <span className="text-[13.5px] font-semibold min-w-[100px] text-center">
              {viewMonth.getFullYear()}年 {viewMonth.getMonth() + 1}月
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="w-7 h-7 grid place-items-center border border-border text-muted-foreground rounded-md hover:text-foreground hover:bg-accent transition-colors cursor-pointer text-[13px]"
            >›</button>
          </div>
          <button
            type="button"
            onClick={pickToday}
            className="px-3 py-1 text-xs text-cyan-400 bg-cyan-500/10 border border-cyan-500/25 rounded-md cursor-pointer hover:bg-cyan-500/20 transition-colors"
          >
            今天
          </button>
        </div>
        <div className="grid grid-cols-7 gap-0.5">
          {['日', '一', '二', '三', '四', '五', '六'].map((w) => (
            <div key={w} className="text-[10px] text-muted-foreground/60 text-center py-0.5 font-medium">{w}</div>
          ))}
          {buildMonthCells(viewMonth, cur).map((cell, i) => {
            if (!cell) return <div key={i} className="h-7" />;
            const disabled = cell.isPast;
            return (
              <button
                key={i}
                type="button"
                disabled={disabled}
                onClick={() => pickDay(cell.date)}
                className={`h-7 grid place-items-center text-[12px] rounded-md transition-colors ${
                  cell.isSelected
                    ? 'bg-cyan-400 text-cyan-950 font-semibold'
                    : disabled
                      ? 'text-muted-foreground/40 opacity-50 cursor-not-allowed'
                      : 'text-foreground hover:bg-accent cursor-pointer'
                } ${cell.isToday && !cell.isSelected ? 'ring-1 ring-cyan-400/70' : ''}`}
              >
                {cell.date.getDate()}
              </button>
            );
          })}
        </div>
      </div>

      {/* 时分秒滚轮 */}
      <div className="flex gap-2">
        <TimeColumn label="时" max={23} value={cur.getHours()} onChange={(h) => setHms(h, cur.getMinutes(), cur.getSeconds())} />
        <TimeColumn label="分" max={59} value={cur.getMinutes()} onChange={(m) => setHms(cur.getHours(), m, cur.getSeconds())} />
        <TimeColumn label="秒" max={59} value={cur.getSeconds()} onChange={(s) => setHms(cur.getHours(), cur.getMinutes(), s)} />
      </div>

      {/* 预览卡 */}
      <div className="flex items-center gap-2.5 p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-lg">
        <div className="w-6 h-6 grid place-items-center rounded-md bg-cyan-500/15 text-cyan-400 text-sm shrink-0">⏱</div>
        <div className="leading-tight">
          <div className="text-xs font-mono text-foreground">将于 {formatDatetimeLocal(cur).replace('T', ' ')} 过期</div>
          <div className="text-[11px] text-muted-foreground">约 {formatDuration(diff)}后</div>
        </div>
      </div>
    </div>
  );
}
