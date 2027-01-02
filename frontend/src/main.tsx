import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { WholePage } from './components/layout/Part';
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';
import { openSharedLink } from './state/sharedLink';
import { applyTextSize, savedTextSize } from './utils/viewMode';

performance.setResourceTimingBufferSize?.(3000); // utils/offline.ts reads from this list which files the page needs
openSharedLink(); // before the first drawing: it may name the screen, the place and the language
applyTextSize(savedTextSize());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WholePage>
      <App />
    </WholePage>
  </StrictMode>
);
