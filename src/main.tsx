import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

const DiagramCardApp = lazy(() =>
  import('./components/DiagramCardApp').then((m) => ({ default: m.DiagramCardApp })),
);
const OnboardingApp = lazy(() =>
  import('./components/OnboardingApp').then((m) => ({ default: m.OnboardingApp })),
);
const PanelApp = lazy(() =>
  import('./components/PanelApp').then((m) => ({ default: m.PanelApp })),
);
const ScreenOverlayApp = lazy(() =>
  import('./components/ScreenOverlayApp').then((m) => ({ default: m.ScreenOverlayApp })),
);

const hash = window.location.hash;

function RootView() {
  if (hash === '#onboarding') {
    return (
      <Suspense fallback={null}>
        <OnboardingApp />
      </Suspense>
    );
  }
  if (hash === '#diagram') {
    return (
      <Suspense fallback={null}>
        <DiagramCardApp />
      </Suspense>
    );
  }
  if (hash.startsWith('#panel')) {
    return (
      <Suspense fallback={null}>
        <PanelApp />
      </Suspense>
    );
  }
  if (hash === '#overlay') {
    return (
      <Suspense fallback={null}>
        <ScreenOverlayApp />
      </Suspense>
    );
  }
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootView />
  </StrictMode>,
);
