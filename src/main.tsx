import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { installApiFallbackTransport } from './utils/staticApiFallback';
import { applyHolidayThemeToDocument, readStoredHolidayTheme } from './utils/festiveTheme';

applyHolidayThemeToDocument(readStoredHolidayTheme());
installApiFallbackTransport();

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
