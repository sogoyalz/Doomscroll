import { BuildGuard } from '@shared/BuildGuard.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Options } from './Options.js';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <BuildGuard>
      <Options />
    </BuildGuard>
  </StrictMode>,
);
