import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// A focused number box changes its value on mouse-wheel scroll — a stray scroll
// over a BOQ quantity would silently edit it. Drop focus instead, so the page
// just scrolls and the value stays as typed.
document.addEventListener('wheel', (e) => {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement && el.type === 'number' && e.target === el) el.blur();
}, { passive: true });
