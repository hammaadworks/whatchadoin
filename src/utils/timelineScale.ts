/**
 * Elastic day scale for My Day (D60): minutes -> pixels, piecewise linear.
 * Each block gets at least `minPx` of height, so a 10-minute habit is as readable as a 1-hour one;
 * the axis stretches only inside short blocks, and empty time keeps the plain `zoom` px/min.
 * Because a block's drawn height now always covers its own minutes, layout can use real time overlap.
 */
export interface TimelineScale {
    /** pixel offset of a minute of the day (0..1440) */
    y: (min: number) => number;
    /** minute of the day at a pixel offset (inverse of y) */
    minAt: (px: number) => number;
    /** total height of the day in px */
    height: number;
}

export function buildTimelineScale(blocks: Array<{ startTime: number; duration: number }>, zoom: number, minPx: number): TimelineScale {
    const clamp = (m: number) => Math.max(0, Math.min(1440, m));
    const spans = blocks
        .map(b => ({ s: clamp(b.startTime), e: clamp(b.startTime + b.duration) }))
        .filter(b => b.e > b.s);
    const cuts = [...new Set([0, 1440, ...spans.flatMap(b => [b.s, b.e])])].sort((a, b) => a - b);

    // pixels per minute for each segment between cuts: base zoom, raised so every short block reaches minPx
    const mins: number[] = [], pxs: number[] = [0];
    for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i]!, b = cuts[i + 1]!;
        let rate = zoom;
        for (const sp of spans) if (sp.s <= a && sp.e >= b) rate = Math.max(rate, minPx / (sp.e - sp.s));
        mins.push(a);
        pxs.push(pxs[i]! + (b - a) * rate);
    }
    mins.push(1440);

    const y = (m: number) => {
        const t = clamp(m);
        let i = 0;
        while (i < mins.length - 2 && mins[i + 1]! <= t) i++;
        const a = mins[i]!, b = mins[i + 1]!;
        return pxs[i]! + (b > a ? (t - a) / (b - a) : 0) * (pxs[i + 1]! - pxs[i]!);
    };
    const minAt = (px: number) => {
        const p = Math.max(0, Math.min(pxs[pxs.length - 1]!, px));
        let i = 0;
        while (i < pxs.length - 2 && pxs[i + 1]! <= p) i++;
        const span = pxs[i + 1]! - pxs[i]!;
        return mins[i]! + (span > 0 ? (p - pxs[i]!) / span : 0) * (mins[i + 1]! - mins[i]!);
    };
    return { y, minAt, height: pxs[pxs.length - 1]! };
}
