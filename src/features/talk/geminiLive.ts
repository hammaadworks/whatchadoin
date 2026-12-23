/**
 * Gemini Live (BidiGenerateContent over a WebSocket, v1beta), on the user's own key. Facts and links: docs/TALK_MODE.md.
 * setup → setupComplete → realtimeInput audio (16 kHz PCM) ⇄ serverContent (24 kHz PCM, transcripts, interrupted) and
 * toolCall → toolResponse. The key goes only to Google (in the `key` query parameter, as Google documents for API keys).
 */
import {base64ToPcm16, captureMic, openMic, pcm16ToBase64, PcmPlayer} from './audio';
import type {TalkSession, TalkStartOptions} from './types';

export const GEMINI_LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
export const GEMINI_IN_RATE = 16000;
export const GEMINI_OUT_RATE = 24000;

export function geminiSetup(o: Pick<TalkStartOptions, 'model' | 'instructions' | 'tools'>) {
    return {
        setup: {
            model: o.model.startsWith('models/') ? o.model : `models/${o.model}`,
            generationConfig: {responseModalities: ['AUDIO'], speechConfig: {voiceConfig: {prebuiltVoiceConfig: {voiceName: 'Kore'}}}},
            systemInstruction: {parts: [{text: o.instructions}]},
            tools: [{functionDeclarations: o.tools}],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            contextWindowCompression: {slidingWindow: {}},
        },
    };
}

/** Close codes/reasons in plain words. */
export function geminiCloseMessage(code: number, reason: string): string {
    if (/api key|API_KEY|permission|unauth/i.test(reason)) return 'Google rejected the key. Check the Gemini key in Settings → AI.';
    if (/quota|exhausted|429/i.test(reason)) return 'This Gemini key is out of quota for live talk right now.';
    if (/not found|not supported|model/i.test(reason)) return `Google did not accept the live model (${reason}).`;
    if (code === 1008 && !reason) return 'The live session closed after a long silence.';
    return reason ? `The live session ended: ${reason}` : 'The live session ended.';
}

export async function startGeminiLive(o: TalkStartOptions): Promise<TalkSession> {
    const {events} = o;
    events.onStatus('connecting');
    const stream = await openMic();
    let player: PcmPlayer | null = null;
    let ws: WebSocket | null = null;
    let mic: Awaited<ReturnType<typeof captureMic>> | null = null;
    let ended = false;
    let userText = '', modelText = '';
    // A new user turn (for the spoken-yes check) starts only with the first words after the model FINISHED a turn:
    // late pieces of the user's request (they can arrive after the tool call) never open a turn of their own.
    let modelTurnDone = true;

    const send = (msg: unknown) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); };
    const end = async () => {
        if (ended) return;
        ended = true;
        await mic?.close();
        stream.getTracks().forEach(t => t.stop());
        await player?.close();
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) ws.close(1000);
    };

    try {
        player = new PcmPlayer(GEMINI_OUT_RATE, (l) => events.onLevel('model', l), o.audioContext);
        await player.resume();
        ws = new WebSocket(`${GEMINI_LIVE_URL}?key=${encodeURIComponent(o.apiKey)}`);
    } catch (err) {
        // nothing may stay open: the mic, the audio context
        await end();
        throw err;
    }
    const sock = ws, out = player;

    sock.onopen = () => send(geminiSetup(o));
    sock.onerror = () => events.onError('Could not reach Gemini Live. Check your connection.');
    sock.onclose = (e) => {
        if (!ended) events.onError(geminiCloseMessage(e.code, e.reason));
        void end().then(() => events.onStatus('closed'));
    };
    sock.onmessage = async (e) => {
        const raw = typeof e.data === 'string' ? e.data : await (e.data as Blob).text();
        let msg: Record<string, any>;
        try { msg = JSON.parse(raw); } catch { return; }
        if (msg.setupComplete) {
            mic = await captureMic(stream, GEMINI_IN_RATE, (pcm) => send({realtimeInput: {audio: {data: pcm16ToBase64(pcm), mimeType: `audio/pcm;rate=${GEMINI_IN_RATE}`}}}), (l) => events.onLevel('user', l));
            events.onStatus('listening');
            return;
        }
        const sc = msg.serverContent;
        if (sc) {
            if (sc.interrupted) { out.stop(); events.onStatus('listening'); }
            for (const part of sc.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) { out.play(base64ToPcm16(part.inlineData.data)); events.onStatus('speaking'); }
            }
            if (sc.inputTranscription?.text) {
                if (modelTurnDone && !userText) { modelTurnDone = false; events.onUserTurnStart(); }
                userText += sc.inputTranscription.text;
                events.onTranscript('user', userText, false);
            }
            if (sc.outputTranscription?.text) {
                if (userText) { events.onTranscript('user', userText, true); userText = ''; }
                modelText += sc.outputTranscription.text;
                events.onTranscript('model', modelText, false);
            }
            if (sc.turnComplete) modelTurnDone = true;
            if (sc.turnComplete || sc.generationComplete) {
                if (userText) { events.onTranscript('user', userText, true); userText = ''; }
                if (modelText) { events.onTranscript('model', modelText, true); modelText = ''; }
                if (!out.speaking) events.onStatus('listening');
            }
        }
        if (msg.toolCall?.functionCalls?.length) {
            modelTurnDone = false; // the model is mid-turn until it has answered (turnComplete)
            if (userText) { events.onTranscript('user', userText, true); userText = ''; }
            const calls = (msg.toolCall.functionCalls as Array<{id: string; name: string; args?: Record<string, unknown>}>).map(c => ({id: c.id, name: c.name, args: c.args ?? {}}));
            const results = await events.onToolCalls(calls);
            send({toolResponse: {functionResponses: calls.map((c, i) => ({id: c.id, name: c.name, response: {result: results[i]}}))}});
        }
        if (msg.goAway) events.onStatus('speaking', `The session ends in ${msg.goAway.timeLeft || 'a moment'}; start Talk again after.`);
    };

    return {
        stop: end,
        setMuted: (m) => mic?.setMuted(m),
        interrupt: () => { out.stop(); events.onStatus('listening'); },
        sendText: (text) => send({realtimeInput: {text}}),
    };
}
