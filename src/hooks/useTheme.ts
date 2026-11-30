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

/** Apply the choice to <html>. 'system' removes the attribute so the OS decides. */
export function applyTheme(choice: ThemeChoice) {
    const root = document.documentElement;
    if (choice === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', choice);
}

/** Call once before the first render so there is no flash of the wrong theme. */
export function initTheme() {
    applyTheme(readChoice());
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
