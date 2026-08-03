import { useState } from 'react';
import { Toaster } from 'sonner';
import { SettingsProvider } from './contexts/SettingsContext';
import { UpdateProvider } from './contexts/UpdateContext';
import { ConnectionProvider } from './contexts/ConnectionContext';
import { MqttProvider } from './contexts/MqttContext';
import { KafkaProvider } from './contexts/KafkaContext';
import { ToolNav } from './components/ToolNav';
import type { ToolId } from './components/ToolNav';
import { SettingsPanel } from './components/SettingsPanel';
import { AutoUpdater } from './components/AutoUpdater';
import { TitleBar } from './components/TitleBar';
import AppInitializer from './components/AppInitializer';
import { RedisTool } from './components/RedisTool';
import { MqttTool } from './components/MqttTool';
import { KafkaTool } from './components/KafkaTool';
import { StreamPlayerTool } from './components/StreamPlayerTool';

function AppContent() {
  const [activeTool, setActiveTool] = useState<ToolId>('redis');
  const [showSettings, setShowSettings] = useState(false);

  const renderTool = () => {
    switch (activeTool) {
      case 'redis':
        return <RedisTool />;
      case 'mqtt':
        return <MqttTool />;
      case 'kafka':
        return <KafkaTool />;
      case 'stream':
        return <StreamPlayerTool />;
      default:
        return <RedisTool />;
    }
  };

  return (
    <div className="flex flex-col h-screen bg-background overflow-hidden">
      <TitleBar />
      <div className="flex flex-1 overflow-hidden">
        <ToolNav
          activeTool={activeTool}
          onToolChange={setActiveTool}
          onOpenSettings={() => setShowSettings(true)}
        />
        <main className="flex-1 flex flex-col overflow-hidden">{renderTool()}</main>
      </div>
      <SettingsPanel open={showSettings} onClose={() => setShowSettings(false)} />
      <AutoUpdater />
    </div>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <UpdateProvider>
      <ConnectionProvider>
        <MqttProvider>
          <KafkaProvider>
            <AppInitializer>
              <AppContent />
              <Toaster richColors position="bottom-right" />
            </AppInitializer>
          </KafkaProvider>
        </MqttProvider>
      </ConnectionProvider>
      </UpdateProvider>
    </SettingsProvider>
  );
}
