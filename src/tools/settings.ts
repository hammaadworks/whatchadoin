/** Settings tools, written once (Phase 4). */
import type { SharedTool } from './common.ts';

export const settingsTools = {
    set_currency: (s, i) => {
        const code = String(i.currency ?? '').toUpperCase().trim();
        if (!/^[A-Z]{3}$/.test(code)) throw new Error('currency is required as a 3-letter code, e.g. INR.');
        return { state: { ...s, settings: { ...s.settings, currency: code } }, result: { success: true, currency: code, message: `Set currency to ${code}.` } };
    }
} satisfies Record<string, SharedTool>;
