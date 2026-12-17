import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/theme.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Register only in production; cache policy remains in the worker.
if (import.meta.env.PROD) {
  void import('./utils/serviceWorker').then(({ registerServiceWorker }) => registerServiceWorker());
}
