import { createRoot } from 'react-dom/client';
import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource/caveat/500.css';
import '@fontsource/dancing-script/500.css';
import '@fontsource/homemade-apple/400.css';
import '@fontsource/sacramento/400.css';
import './styles.css';
import { App } from './App';

// a file dropped outside a drop area must never replace the app itself
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());
createRoot(document.getElementById('root')!).render(<App />);
