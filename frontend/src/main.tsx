import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { WholePage } from './components/layout/Part';
import '@fontsource-variable/inter';
import '@fontsource/noto-sans-bengali/400.css';
import '@fontsource/noto-sans-bengali/600.css';
import '@fontsource/noto-sans-bengali/700.css';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WholePage><App /></WholePage>
  </StrictMode>
);
