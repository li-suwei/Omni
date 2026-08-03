import { Database, Settings, Play, Radio, Layers } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';

export type ToolId = 'redis' | 'stream' | 'mqtt' | 'kafka';

interface ToolItem {
  id: ToolId;
  name: string;
  icon: typeof Database;
}

interface ToolNavProps {
  activeTool: ToolId;
  onToolChange: (tool: ToolId) => void;
  onOpenSettings: () => void;
}

const TOOLS: ToolItem[] = [
  { id: 'redis', name: '', icon: Database },
  { id: 'mqtt', name: '', icon: Radio },
  { id: 'kafka', name: '', icon: Layers },
  { id: 'stream', name: '', icon: Play },
];

export function ToolNav({ activeTool, onToolChange, onOpenSettings }: ToolNavProps) {
  const { t } = useSettings();

  const nameMap: Record<ToolId, string> = {
    redis: t.toolRedis,
    mqtt: t.toolMqtt,
    kafka: t.toolKafka || 'Kafka',
    stream: t.toolStream,
  };

  const tools: ToolItem[] = TOOLS.map(it => ({ ...it, name: nameMap[it.id] }));

  return (
    <aside className="w-14 bg-sidebar flex flex-col items-center py-3 z-10 shrink-0">
      {/* 工具图标导轨：纯图标，无 logo / 无文字 / 无折叠 */}
      <nav className="flex-1 flex flex-col items-center gap-1 w-full px-1">
        {tools.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              onClick={() => onToolChange(tool.id)}
              title={tool.name}
              className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                isActive
                  ? 'bg-cyan-500/10 text-cyan-500'
                  : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
              }`}
            >
              <Icon className="w-5 h-5" />
            </button>
          );
        })}
      </nav>

      {/* 底部设置 */}
      <div className="w-full px-1 pt-2 mt-1 flex justify-center">
        <button
          onClick={onOpenSettings}
          title={t.settings}
          className="w-10 h-10 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors cursor-pointer"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
    </aside>
  );
}
