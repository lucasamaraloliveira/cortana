import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { DiagramCardApp } from './components/DiagramCardApp';
import { PanelApp } from './components/PanelApp';

const hash = window.location.hash;

function RootView() {
  if (hash === '#diagram') {
    return <DiagramCardApp />;
  }
  if (hash === '#panel') {
    return <PanelApp />;
  }
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootView />
  </StrictMode>,
);
