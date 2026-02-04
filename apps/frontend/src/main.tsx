import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { MediaProvider } from './context/Media.provider';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MediaProvider>
      <App />
    </MediaProvider>
  </React.StrictMode>,
);