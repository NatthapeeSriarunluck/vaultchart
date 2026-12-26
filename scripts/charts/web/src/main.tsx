import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app/App';
import { migrate } from './app/migrate';
import { arrive } from './app/place';
import { dropCopies, dropOldCopies } from './data/saved';
import { store } from './data/store';
import { wear } from './ds/theme';

// On the hosted copy, Back after signing out would bring every figure back from memory. They are hidden at once, as loading again takes a moment.
addEventListener('pageshow', e => { if (e.persisted) { document.documentElement.hidden = true; location.reload(); } });
migrate();
dropOldCopies();
wear(store.get('look', 'dark'));      // before the first paint
arrive();                                                                 // so that an old address never opens the wrong page first
// Should the app break, then not on the same copy each time it is opened.
createRoot(document.getElementById('root')!, { onUncaughtError: error => { dropCopies(); reportError(error); } }).render(<App />);
