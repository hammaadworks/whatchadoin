import {createRoot} from 'react-dom/client'
import './styles/tokens.css'
import './index.css'
import App from './App'
import './styles/shell.css'
import './styles/gist.css'
import './styles/quotes.css'
import './styles/focus-clicker.css'
import './styles/timelog.css'
import './styles/areas.css'
import './styles/whatchadoin-ai.css'
import {initTheme} from './hooks/useTheme'
import {storageManager} from './services/storageManager'
import {initSync} from './sync'
import {polyfill} from "mobile-drag-drop";
import {scrollBehaviourDragImageTranslateOverride} from "mobile-drag-drop/scroll-behaviour";
import "mobile-drag-drop/default.css";

polyfill({
    dragImageTranslateOverride: scrollBehaviourDragImageTranslateOverride,
    holdToDrag: 150,
    tryFindDraggableTarget: (event: TouchEvent) => {
        const target = event.target as HTMLElement | null;
        if (target && target.closest('input, button, select, textarea, .no-drag, [data-no-drag]')) {
            return undefined;
        }
        let el = target;
        while (el && el !== document.body) {
            if (el.getAttribute && el.getAttribute('draggable') === 'false') return undefined;
            if (el.draggable || (el.getAttribute && el.getAttribute('draggable') === 'true')) {
                return el;
            }
            el = el.parentElement;
        }
        return undefined;
    }
});

window.addEventListener('touchmove', function () {
}, {passive: false});

initTheme();
storageManager.init();
initSync();

createRoot(document.getElementById('root')!).render(<App/>)
