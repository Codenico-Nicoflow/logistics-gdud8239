import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { store } from './app/store';
import { App } from './app/App';
import { ToastProvider } from './components/toast';
import './index.css';
import { registerServiceWorker } from './lib/push';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

registerServiceWorker();

createRoot(root).render(
  <StrictMode>
    <Provider store={store}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </Provider>
  </StrictMode>,
);
