import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { applyColorScheme } from './theme/manager.ts';
import './index.css';

applyColorScheme('system');

const root = document.getElementById('root');
if (!root) throw new Error('elemento #root ausente');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
