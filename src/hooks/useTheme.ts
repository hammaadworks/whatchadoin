import {useCallback, useEffect, useState} from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'whatchadoin_theme';

function readChoice(): ThemeChoice {
    try {
        const v = localStorage.getItem(KEY);
        if (v === 'light' || v === 'dark') return v;
    } catch {
        // storage can be blocked; fall back to the system theme
    }
    return 'system';
}

/** Inside Obsidian, "System" means Obsidian's own light/dark (sent by the plugin), not the OS. */
const hostTheme = (): 'light' | 'dark' | undefined =>
    (window as unknown as { __WHATCHADOIN_HOST__?: { obsidianTheme?: 'light' | 'dark' } }).__WHATCHADOIN_HOST__?.obsidianTheme;

/** Apply the choice to <html>. 'system' follows Obsidian when hosted there, else removes the attribute so the OS decides. */
export function applyTheme(choice: ThemeChoice) {
    const root = document.documentElement;
    const effective = choice === 'system' ? hostTheme() : choice;
    if (effective) root.setAttribute('data-theme', effective);
    else root.removeAttribute('data-theme');
}

/** Call once before the first render so there is no flash of the wrong theme. */
export function initTheme() {
    applyTheme(readChoice());
    // Obsidian sends its theme on load and on every change; re-apply the saved choice against it.
    window.addEventListener('whatchadoin_host_theme', () => applyTheme(readChoice()));
}

export function useTheme() {
    const [choice, setChoiceState] = useState<ThemeChoice>(readChoice);

    useEffect(() => {
        applyTheme(choice);
    }, [choice]);

    const setChoice = useCallback((next: ThemeChoice) => {
        try {
            if (next === 'system') localStorage.removeItem(KEY);
            else localStorage.setItem(KEY, next);
        } catch {
            // ignore: the choice still applies for this session
        }
        setChoiceState(next);
    }, []);

    return {choice, setChoice};
}
