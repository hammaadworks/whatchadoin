/**
 * OpenAI Realtime over WebRTC, on the user's own key: the device mints a short-lived client secret with the key
 * (POST /v1/realtime/client_secrets), then exchanges SDP with that secret (POST /v1/realtime/calls); events travel on the
 * "oai-events" data channel. The key itself never goes into the WebRTC session. Facts and links: docs/TALK_MODE.md.
 */
import {transportFetch} from '../../utils/aiProviders';
import {AC, openMic, rms} from './audio';
import type {TalkSession, TalkStartOptions} from './types';

export const OPENAI_API = 'https://api.openai.com/v1/realtime';

export function openaiSession(o: Pick<TalkStartOptions, 'model' | 'instructions' | 'tools'>) {
    return {type: 'realtime', model: o.model, instructions: o.instructions, tools: o.tools, tool_choice: 'auto', audio: {output: {voice: 'marin'}}};
}

const level = (an: AnalyserNode, buf: Float32Array<ArrayBuffer>) => { an.getFloatTimeDomainData(buf); return rms(buf); };

export async function startOpenAIRealtime(o: TalkStartOptions): Promise<TalkSession> {
    const {events} = o;
    events.onStatus('connecting');
    const res = await transportFetch(`${OPENAI_API}/client_secrets`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({session: openaiSession(o)}),
    });
    if (!res.ok) throw new Error(`API error (${res.status}): ${await res.text()}`);
    const secret = (await res.json())?.value as string | undefined;
    if (!secret) throw new Error('OpenAI returned no session secret.');

    const stream = await openMic();
    let pc: RTCPeerConnection | null = null;
    let dc: RTCDataChannel | null = null;
    let tick: ReturnType<typeof setInterval> | undefined;
    const audio = new Audio();
    audio.autoplay = true;
    // the context made during the tap that opened Talk (iPhone), else our own; closed when the talk ends
    const ctx = o.audioContext ?? new (AC())();
    let ended = false;
    const end = async () => {
        if (ended) return;
        ended = true;
        clearInterval(tick);
        dc?.close(); pc?.close();
        stream.getTracks().forEach(t => t.stop());
        audio.srcObject = null;
        await ctx.close().catch(() => undefined);
        events.onStatus('closed');
    };
    const send = (m: unknown) => { if (dc?.readyState === 'open') dc.send(JSON.stringify(m)); };

    try {
        await ctx.resume().catch(() => undefined);
        pc = new RTCPeerConnection();
        const meters: Array<() => void> = [];
        const meter = (s: MediaStream, who: 'user' | 'model') => {
            const an = ctx.createAnalyser();
            an.fftSize = 1024;
            ctx.createMediaStreamSource(s).connect(an);
            const buf = new Float32Array(an.fftSize);
            meters.push(() => events.onLevel(who, level(an, buf)));
        };
        meter(stream, 'user');
        pc.ontrack = (e) => { audio.srcObject = e.streams[0]!; meter(e.streams[0]!, 'model'); };
        const track = stream.getAudioTracks()[0]!;
        pc.addTrack(track, stream);
        dc = pc.createDataChannel('oai-events');
        tick = setInterval(() => meters.forEach(m => m()), 100);

        let modelText = '';
        // OpenAI refuses response.create while a response is active. So: the function calls of one response are
        // collected and run together when it is done (count-along merges them, talkSession), their outputs added, then
        // ONE response.create; the on-screen Yes/No (sendText) also waits for the active response to finish.
        let responding = false;
        let wantResponse = false;
        let queued: Array<{id: string; name: string; args: Record<string, unknown>}> = [];
        let running: Promise<void> = Promise.resolve();
        const askForResponse = () => {
            if (responding) { wantResponse = true; return; }
            wantResponse = false;
            responding = true; // until response.created / response.done say otherwise
            send({type: 'response.create'});
        };
        dc.onopen = () => {
            // input transcription (lets Talk hear the spoken "yes"); its exact nesting is unverified (docs/TALK_MODE.md), so
            // it goes in its own update: if OpenAI refuses it, the error is recoverable and the session keeps working
            send({type: 'session.update', session: {type: 'realtime', audio: {input: {transcription: {model: 'gpt-live-transcribe'}}}}});
            events.onStatus('listening');
        };
        const p = pc;
        p.onconnectionstatechange = () => { if (p.connectionState === 'failed' || p.connectionState === 'disconnected') { events.onError('The OpenAI connection dropped.'); void end(); } };
        dc.onmessage = (e) => {
            let m: Record<string, any>;
            try { m = JSON.parse(String(e.data)); } catch { return; }
            switch (m.type) {
                case 'input_audio_buffer.speech_started': events.onUserTurnStart(); events.onStatus('listening'); break;
                case 'conversation.item.input_audio_transcription.completed': events.onTranscript('user', String(m.transcript || ''), true); break;
                case 'response.output_audio_transcript.delta': modelText += m.delta || ''; events.onTranscript('model', modelText, false); events.onStatus('speaking'); break;
                case 'response.output_audio_transcript.done': events.onTranscript('model', String(m.transcript || modelText), true); modelText = ''; break;
                case 'response.created': responding = true; break;
                case 'response.function_call_arguments.done': {
                    let args: Record<string, unknown> = {};
                    try { args = JSON.parse(m.arguments || '{}'); } catch { /* the runner reports the bad call */ }
                    queued.push({id: m.call_id, name: m.name, args});
                    break;
                }
                case 'response.done': {
                    responding = false;
                    events.onStatus('listening');
                    const calls = queued;
                    queued = [];
                    running = running.then(async () => {
                        if (calls.length) {
                            const outs = await events.onToolCalls(calls);
                            calls.forEach((c, i) => send({type: 'conversation.item.create', item: {type: 'function_call_output', call_id: c.id, output: outs[i]}}));
                            askForResponse();
                        } else if (wantResponse) askForResponse();
                    });
                    break;
                }
                case 'error': if (/response/i.test(JSON.stringify(m.error ?? ''))) responding = false; if (!/transcription/i.test(JSON.stringify(m.error ?? ''))) events.onError(String(m.error?.message || 'OpenAI reported an error.')); break;
            }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdp = await transportFetch(`${OPENAI_API}/calls`, {method: 'POST', headers: {Authorization: `Bearer ${secret}`, 'Content-Type': 'application/sdp'}, body: offer.sdp});
        if (!sdp.ok) throw new Error(`API error (${sdp.status}): ${await sdp.text()}`);
        await pc.setRemoteDescription({type: 'answer', sdp: await sdp.text()});
        return {
            stop: end,
            setMuted: (muted) => { track.enabled = !muted; },
            interrupt: () => { send({type: 'response.cancel'}); send({type: 'output_audio_buffer.clear'}); },
            sendText: (text) => {
                send({type: 'conversation.item.create', item: {type: 'message', role: 'user', content: [{type: 'input_text', text}]}});
                askForResponse();
            },
        };
    } catch (err) {
        // nothing may stay open after a failed start: the mic, the meters, the connection, the audio context
        await end();
        throw err;
    }
}
