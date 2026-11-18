import { createRoot } from 'react-dom/client';
import '../../themes/base.css';
import './session.css';
import { SessionApp } from './SessionApp';

createRoot(document.getElementById('root')!).render(<SessionApp />);
