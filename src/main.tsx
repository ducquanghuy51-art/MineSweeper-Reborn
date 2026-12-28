import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './layout.css';
import './sidebar.css';

createRoot(document.getElementById('root')!).render(<App />);
