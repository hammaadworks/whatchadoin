/** Colour helpers for user-chosen colours (goal, habit, block colours). WCAG 2.x relative luminance and contrast. */

function parseHex(hex: string | undefined): [number, number, number] | null {
    if (!hex || typeof hex !== 'string') return null;
    let h = hex.trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function luminance([r, g, b]: [number, number, number]): number {
    const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(a: string, b: string): number {
    const ra = parseHex(a), rb = parseHex(b);
    if (!ra || !rb) return 1;
    const la = luminance(ra), lb = luminance(rb);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Dark or white ink, whichever reads better on a solid user colour (used for a checkmark or a label on that colour). */
export function readableInk(bgHex: string | undefined): string {
    const rgb = parseHex(bgHex);
    if (!rgb) return '#FFFFFF';
    return luminance(rgb) > 0.18 ? '#0E0E0D' : '#FFFFFF';
}

const NAMED: Array<[string, string]> = [
    ['red', '#FF595E'], ['orange', '#FF9F1C'], ['yellow', '#FFCA3A'], ['green', '#8AC926'], ['teal', '#00F5D4'],
    ['blue', '#1982C4'], ['indigo', '#4361EE'], ['purple', '#6A4C93'], ['pink', '#F15BB5'], ['grey', '#808080'],
    ['black', '#000000'], ['white', '#FFFFFF'], ['brown', '#8B5A2B'], ['cyan', '#00BFFF'], ['lime', '#B5E61D']
];

/** Plain colour name for a swatch's accessible label (nearest of a small named set). */
export function colorName(hex: string | undefined): string {
    const rgb = parseHex(hex);
    if (!rgb) return 'colour';
    let best = 'colour', bestD = Infinity;
    for (const [name, h] of NAMED) {
        const c = parseHex(h)!;
        const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
        if (d < bestD) { bestD = d; best = name; }
    }
    return best;
}

/** The swatches every colour picker offers (habits, goals, counters). */
export const PRESET_COLORS = ['#FF595E', '#FF9F1C', '#FFCA3A', '#8AC926', '#00F5D4', '#1982C4', '#4361EE', '#6A4C93', '#F15BB5', '#E07A5F'] as const;

export const randomPresetColor = (): string => PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)]!;
