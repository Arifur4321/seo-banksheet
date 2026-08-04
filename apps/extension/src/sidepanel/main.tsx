/**
 * Side-panel entry point. Mounts React and nothing else.
 *
 * StrictMode is deliberately on: it double-invokes effects in development,
 * which is exactly how you catch an effect that analyses the page on mount
 * instead of waiting for the button.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createChromeBridge } from './bridge';
import './styles.css';

const container = document.getElementById('root');

if (container === null) {
    throw new Error('Side panel root element is missing.');
}

createRoot(container).render(
    <StrictMode>
        <App bridge={createChromeBridge()} />
    </StrictMode>,
);
