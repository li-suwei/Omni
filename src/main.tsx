import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './app/globals.css';
import { initStorage } from './lib/storage';

// 尽早触发存储初始化，使其与 Vite 模块加载 / React 首屏并行进行，
// 而不是串行卡住首屏。各 Provider 在挂载后按需 await initStorage()。
initStorage().catch((err) => console.error('Failed to initialize storage:', err));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
