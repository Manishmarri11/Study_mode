import { createRoot } from 'react-dom/client';
import '../../themes/base.css';
import './blocked.css';
import { BlockedApp } from './BlockedApp';

// blocked.html is web-accessible (required for redirects), so refuse to render in a frame
// to avoid clickjacking the "continue anyway" button.
if (window.top === window) {
  createRoot(document.getElementById('root')!).render(<BlockedApp />);
}
