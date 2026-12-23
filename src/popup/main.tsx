import { BuildGuard } from '@shared/BuildGuard.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Popup } from './Popup.js';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <BuildGuard>
      <Popup />
    </BuildGuard>
  </StrictMode>,
);
