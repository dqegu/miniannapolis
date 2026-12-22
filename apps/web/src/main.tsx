import { createRoot } from 'react-dom/client';
import '@fontsource/exo-2/600.css';
import '@fontsource/exo-2/800.css';
import '@fontsource/exo-2/900-italic.css';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
