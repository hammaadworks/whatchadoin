/**
 * A soft tick per count in the full-screen clicker, so counting (dhikr, reps) needs no look at the screen. iPhone
 * ignores vibration on the web, so sound is the only feedback there. A per-device choice (like Vivid Counter's
 * settings): localStorage, not the planner file. Made with Web Audio: no sound files to ship.
 */
const KEY = 'wcd:tap-sound';

export type TapSound = 'add' | 'back' | 'met';

export function tapSoundOn(): boolean {
    try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

export function setTapSoundOn(on: boolean): void {
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: the choice lasts this visit only */ }
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
        if (!ctx || ctx.state === 'closed') ctx = new Ctor();
        // iOS unlocks audio inside the tap that asks for it; a call or Siri leaves it 'interrupted', not 'suspended'
        if (ctx.state !== 'running') ctx.resume().catch(() => undefined);
        return ctx;
    } catch {
        return null; // a view that refuses audio stays silent
    }
}

/** One short note: a quick attack and a soft exponential fade, quiet enough for a masjid corner. */
function note(a: AudioContext, freq: number, at: number, length = 0.07, peak = 0.07) {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(a.destination);
    osc.start(at);
    osc.stop(at + length + 0.02);
}

/** add: a light tick · back: a lower tick · met: a rising two-note chime. Silent when switched off or unsupported. */
export function playTapSound(kind: TapSound): void {
    if (!tapSoundOn()) return;
    const a = audio();
    if (!a) return;
    try {
        const t = a.currentTime;
        if (kind === 'add') note(a, 880, t);
        else if (kind === 'back') note(a, 520, t);
        else { note(a, 660, t, 0.16, 0.08); note(a, 990, t + 0.12, 0.28, 0.08); }
    } catch { /* silent rather than a broken tap */ }
}
