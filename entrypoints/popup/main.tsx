import { createRoot } from 'react-dom/client';
import '../../themes/base.css';
import './popup.css';
import { PopupApp } from './PopupApp';

createRoot(document.getElementById('root')!).render(<PopupApp />);
