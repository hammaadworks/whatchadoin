/**
 * Microphone in, speech out, for Talk mode. Gemini Live takes 16-bit PCM at 16 kHz and sends 16-bit PCM at 24 kHz
 * (docs/TALK_MODE.md); the browser's audio runs at its own rate, so the mic is resampled here.
 */

export class MicError extends Error {
    constructor(public kind: 'denied' | 'missing' | 'unsupported', message: string) { super(message); }
}

/** One plain sentence for each way the mic can fail. */
export async function openMic(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) throw new MicError('unsupported', 'This browser gives no microphone here.');
    try {
        return await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1}});
    } catch (err) {
        const name = (err as {name?: string})?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError') throw new MicError('denied', 'The microphone is blocked. Allow it for this app (browser or Obsidian settings) and try again.');
        if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new MicError('missing', 'No microphone found.');
        throw new MicError('unsupported', `The microphone did not start (${name || 'unknown error'}).`);
    }
}

export const AC = (): typeof AudioContext => (window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext);

/** Float samples at `from` Hz → 16-bit PCM at `to` Hz (linear interpolation; speech only needs this much). */
export function resampleToPcm16(input: Float32Array, from: number, to: number): Int16Array {
    const ratio = from / to;
    const out = new Int16Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) {
        const x = i * ratio, j = Math.floor(x), f = x - j;
        const v = (input[j] ?? 0) * (1 - f) + (input[j + 1] ?? input[j] ?? 0) * f;
        out[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    }
    return out;
}

export const rms = (pcm: Int16Array | Float32Array) => {
    if (!pcm.length) return 0;
    let sum = 0;
    const scale = pcm instanceof Int16Array ? 32768 : 1;
    for (let i = 0; i < pcm.length; i++) { const v = pcm[i]! / scale; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / pcm.length) * 4);
};

export function pcm16ToBase64(pcm: Int16Array): string {
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

export function base64ToPcm16(b64: string): Int16Array {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
}

/** Captures the mic as 16-bit PCM chunks (~100 ms) at `rate`; `muted` sends silence-free nothing. */
export async function captureMic(stream: MediaStream, rate: number, onChunk: (pcm: Int16Array) => void, onLevel: (level: number) => void) {
    const ctx = new (AC())();
    const source = ctx.createMediaStreamSource(stream);
    let muted = false;
    let buffer: Float32Array[] = [];
    let length = 0;
    const want = Math.round(ctx.sampleRate / 10);
    const push = (frame: Float32Array) => {
        if (muted) return;
        buffer.push(frame); length += frame.length;
        if (length < want) return;
        const all = new Float32Array(length);
        let o = 0;
        for (const b of buffer) { all.set(b, o); o += b.length; }
        buffer = []; length = 0;
        onLevel(rms(all));
        onChunk(resampleToPcm16(all, ctx.sampleRate, rate));
    };
    // shortcut: ScriptProcessorNode is deprecated but works everywhere (iPhone WKWebView too). An AudioWorklet needs a
    // module URL, and the app's CSP (index.html script-src, also inside the Obsidian frame) rightly refuses blob: scripts.
    // Upgrade when the build can ship the worklet as a same-origin file.
    const node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => push(new Float32Array(e.inputBuffer.getChannelData(0)));
    const sink = ctx.createGain();
    sink.gain.value = 0; // keeps the graph pulling without playing the mic back
    source.connect(node);
    node.connect(sink).connect(ctx.destination);
    if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
    return {
        setMuted(m: boolean) { muted = m; if (m) onLevel(0); },
        async close() { source.disconnect(); node.disconnect(); await ctx.close().catch(() => undefined); },
    };
}

/** Plays 16-bit PCM chunks back to back; `stop()` drops what is queued (the user interrupted). */
export class PcmPlayer {
    private ctx: AudioContext;
    private next = 0;
    private sources = new Set<AudioBufferSourceNode>();
    /** `ctx`: one made during the tap that opened Talk (iPhone only lets audio start from a tap). */
    constructor(private rate: number, private onLevel: (level: number) => void = () => {}, ctx?: AudioContext) {
        this.ctx = ctx ?? new (AC())();
    }

    async resume() { if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined); }

    play(pcm: Int16Array) {
        if (!pcm.length) return;
        const buf = this.ctx.createBuffer(1, pcm.length, this.rate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i]! / 32768;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        const at = Math.max(this.next, this.ctx.currentTime + 0.03);
        src.start(at);
        this.next = at + buf.duration;
        this.sources.add(src);
        this.onLevel(rms(pcm));
        src.onended = () => { this.sources.delete(src); if (!this.sources.size) this.onLevel(0); };
    }

    get speaking() { return this.sources.size > 0; }

    stop() {
        this.sources.forEach(s => { try { s.stop(); } catch { /* already ended */ } });
        this.sources.clear();
        this.next = 0;
        this.onLevel(0);
    }

    async close() { this.stop(); await this.ctx.close().catch(() => undefined); }
}

/** Settings → AI "Test microphone": opens the mic and reports its level for `ms` (the iPhone spike, D123 step 1). */
export async function testMic(onLevel: (level: number) => void, ms = 5000): Promise<void> {
    const stream = await openMic();
    const cap = await captureMic(stream, 16000, () => {}, onLevel);
    await new Promise(r => setTimeout(r, ms));
    await cap.close();
    stream.getTracks().forEach(t => t.stop());
    onLevel(0);
}

/** An audio context made and resumed inside a tap (iPhone starts audio only from one); null without Web Audio. */
export function tapAudioContext(): AudioContext | null {
    try {
        const ctx = new (AC())();
        void ctx.resume().catch(() => undefined);
        return ctx;
    } catch {
        return null;
    }
}
