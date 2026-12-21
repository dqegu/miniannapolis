import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// No StrictMode: the Pixi scene is created imperatively and double-mounting it
// in development would create two canvases.
createRoot(document.getElementById('root')!).render(<App />);
