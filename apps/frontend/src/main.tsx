import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { MediaProvider } from './context/Media.provider';
import { LanguageProvider } from './i18n';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <MediaProvider>
        <App />
      </MediaProvider>
    </LanguageProvider>
  </React.StrictMode>,
);
