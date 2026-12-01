import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installApiFallbackTransport } from './utils/staticApiFallback';

installApiFallbackTransport();

createRoot(document.getElementById('root')!).render(<App />);
