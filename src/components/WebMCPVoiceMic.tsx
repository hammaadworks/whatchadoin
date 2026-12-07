import { useState, useRef, useEffect, useCallback } from 'react';
import {toast} from '../utils/toast';
import { Mic, MicOff, Loader2, Volume2, VolumeX, Check, X } from 'lucide-react';
import { AI_TOOL_DEFINITIONS } from '../features/ai/toolDefinitions';
import { sendToProvider } from '../utils/aiProviders';
import { loadAIConfig } from '../services/aiConfigStore';

interface WebMCPVoiceMicProps {
    className?: string;
    onToolExecuted?: (toolName: string, result: any) => void;
}

/** Obsidian's iOS web view has no speech recognition: there the mic is hidden instead of failing on tap. */
const SPEECH_SUPPORTED = typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

const SILENCE_TIMEOUT_MS = 3500; // Increased to 3.5s for natural speaking pauses

function getBestNaturalVoice(): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;

    const PREFERRED_PATTERNS = [
        /Ava/i,
        /Samantha.*Enhanced/i,
        /Samantha/i,
        /Google US English/i,
        /Natural.*English/i,
        /Microsoft Jenny/i,
        /Microsoft Aria/i,
        /Daniel.*Enhanced/i,
        /Serena/i,
        /Victoria/i,
        /Karen/i
    ];

    for (const pattern of PREFERRED_PATTERNS) {
        const match = voices.find(v => pattern.test(v.name) && v.lang.startsWith('en'));
        if (match) return match;
    }

    const anyEn = voices.find(v => v.lang.startsWith('en') && !v.name.includes('Fred') && !v.name.includes('Albert') && !v.name.includes('Bad News'));
    return anyEn || voices[0] || null;
}

/**
 * Fuzzy score between search query and target string
 */
function fuzzyScore(query: string, target: string): number {
    const q = query.toLowerCase().trim();
    const t = target.toLowerCase().trim();
    if (t === q) return 1.0;
    if (t.includes(q)) return 0.8;
    if (q.includes(t)) return 0.7;

    // Word token intersection
    const qTokens = q.split(/\s+/);
    const tTokens = t.split(/\s+/);
    let matched = 0;
    for (const qtok of qTokens) {
        if (tTokens.some(ttok => ttok.startsWith(qtok) || qtok.startsWith(ttok))) {
            matched++;
        }
    }
    return matched / Math.max(qTokens.length, tTokens.length);
}

export default function WebMCPVoiceMic({ className, onToolExecuted }: WebMCPVoiceMicProps) {
    const [status, setStatus] = useState<'idle' | 'listening' | 'processing' | 'speaking'>('idle');
    const statusRef = useRef(status);
    useEffect(() => { statusRef.current = status; }, [status]);

    const [transcript, setTranscript] = useState<string>('');
    const [lastResult, setLastResult] = useState<{ tool: string; message: string } | null>(null);
    const [showHud, setShowHud] = useState<boolean>(false);
    const [isMuted, setIsMuted] = useState<boolean>(() => {
        try {
            return localStorage.getItem('whatchadoin_voice_muted') === 'true';
        } catch {
            return false;
        }
    });

    const recognitionRef = useRef<any>(null);
    const silenceTimerRef = useRef<any>(null);
    const hudTimeoutRef = useRef<any>(null);
    const accumulatedTextRef = useRef<string>('');

    // Preload natural speech voices
    useEffect(() => {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.onvoiceschanged = () => {
                getBestNaturalVoice();
            };
        }
    }, []);

    const toggleMute = (e: React.MouseEvent) => {
        e.stopPropagation();
        setIsMuted(prev => {
            const next = !prev;
            try { localStorage.setItem('whatchadoin_voice_muted', String(next)); } catch {}
            if (next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
            }
            return next;
        });
    };

    const speakResponse = useCallback((text: string) => {
        if (isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
            setStatus('idle');
            return;
        }
        window.speechSynthesis.cancel();
        const clean = text.replace(/[*_#`]/g, '').trim();
        if (!clean) {
            setStatus('idle');
            return;
        }

        const utterance = new SpeechSynthesisUtterance(clean);
        const naturalVoice = getBestNaturalVoice();
        if (naturalVoice) utterance.voice = naturalVoice;

        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.onstart = () => setStatus('speaking');
        utterance.onend = () => setStatus('idle');
        utterance.onerror = () => setStatus('idle');
        window.speechSynthesis.speak(utterance);
    }, [isMuted]);

    const executeWebMCPTool = useCallback(async (toolName: string, args: any = {}) => {
        const mc = (window as any).modelContext || (navigator as any).modelContext;
        if (!mc || typeof mc.executeTool !== 'function') {
            throw new Error("WebMCP (modelContext) is not initialized.");
        }
        const response = await mc.executeTool(toolName, args);
        let parsedResult: any = response;
        if (response && Array.isArray(response.content) && response.content[0]?.text) {
            try {
                parsedResult = JSON.parse(response.content[0].text);
            } catch {
                parsedResult = { message: response.content[0].text };
            }
        }
        if (onToolExecuted) onToolExecuted(toolName, parsedResult);
        return parsedResult;
    }, [onToolExecuted]);

    const processVoiceIntent = useCallback(async (text: string) => {
        if (!text.trim()) {
            setStatus('idle');
            return;
        }

        setStatus('processing');
        setShowHud(true);
        if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);

        const clean = text.toLowerCase().trim();

        try {
            // Helper: Read active habits and counters for fuzzy matching
            let habitList: any[] = [];
            let counterList: any[] = [];
            try {
                const mc = (window as any).modelContext || (navigator as any).modelContext;
                if (mc) {
                    const stateRes = await mc.executeTool('read_app_state', {});
                    let raw = stateRes;
                    if (stateRes && Array.isArray(stateRes.content) && stateRes.content[0]?.text) {
                        raw = JSON.parse(stateRes.content[0].text);
                    }
                    habitList = raw.habits || [];
                    counterList = raw.counters || [];
                }
            } catch {}

            const findBestHabit = (nameQuery: string) => {
                if (!nameQuery || habitList.length === 0) return nameQuery;
                let bestMatch = null;
                let highestScore = 0;
                for (const h of habitList) {
                    const score = fuzzyScore(nameQuery, h.name || '');
                    if (score > highestScore && score >= 0.4) {
                        highestScore = score;
                        bestMatch = h.name;
                    }
                }
                return bestMatch || nameQuery;
            };

            const findBestCounter = (nameQuery: string) => {
                if (!nameQuery || counterList.length === 0) return null;
                let bestMatch = null;
                let highestScore = 0;
                for (const c of counterList) {
                    const score = fuzzyScore(nameQuery, c.name || '');
                    if (score > highestScore && score >= 0.4) {
                        highestScore = score;
                        bestMatch = c;
                    }
                }
                return bestMatch;
            };

            // 1. Direct Intent: "What's lagging in [habit]"
            const scopedLagMatch = clean.match(/what(?:'s|\s+is)\s+lagging\s+(?:in|for|on)\s+([a-z0-9\s'-]+)/i) ||
                                  clean.match(/lag(?:ging)?\s+(?:in|for|on)\s+([a-z0-9\s'-]+)/i);
            if (scopedLagMatch && scopedLagMatch[1]) {
                const targetHabit = findBestHabit(scopedLagMatch[1].trim());
                const res = await executeWebMCPTool('read_lagging', { habitName: targetHabit });
                const reply = res.message || `Checked lagging for ${targetHabit}.`;
                setLastResult({ tool: 'read_lagging', message: reply });
                speakResponse(reply);
                return;
            }

            // 2. Direct Intent: General "What's lagging" / "What am I behind on"
            if (/what(?:'s|\s+is)\s+lagging/i.test(clean) || clean === 'lagging' || /behind/i.test(clean)) {
                const res = await executeWebMCPTool('read_lagging', {});
                const reply = res.message || 'Checked lagging habits.';
                setLastResult({ tool: 'read_lagging', message: reply });
                speakResponse(reply);
                return;
            }

            // 3. Daily Briefing / Summary: "daily summary", "briefing", "how am i doing"
            if (/daily\s+summary|briefing|status\s+report|how\s+did\s+i\s+do/i.test(clean)) {
                // read_daily_gist is the shared tool (get_daily_summary exists only on the MCP server, so this always failed silently)
                try {
                    const res = await executeWebMCPTool('read_daily_gist', {});
                    const score = res?.score;
                    const reply = score ? `${score.done} of ${score.total} habits done today.${res.carriedOver?.length ? ` ${res.carriedOver.length} carried over.` : ''}` : 'Your day is open in the Daily Gist.';
                    setLastResult({ tool: 'read_daily_gist', message: reply });
                    speakResponse(reply);
                } catch (err) {
                    const reply = `I could not read today's summary: ${err instanceof Error ? err.message : String(err)}`;
                    setLastResult({ tool: 'read_daily_gist', message: reply });
                    speakResponse(reply);
                }
                return;
            }

            // 4. Counter Intents: "increment pushups", "add 1 to counter", "decrement water"
            const counterMatch = clean.match(/(?:increment|add\s+(\d+)\s+to|plus\s+(\d+)\s+on)\s+([a-z0-9\s'-]+)/i) ||
                                 clean.match(/(?:decrement|minus\s+(\d+)\s+from)\s+([a-z0-9\s'-]+)/i);
            if (counterMatch) {
                const isDec = /decrement|minus/i.test(clean);
                const deltaNum = parseInt(counterMatch[1] || counterMatch[2] || '1', 10);
                const delta = isDec ? -deltaNum : deltaNum;
                const matchedRaw = counterMatch[counterMatch.length - 1];
                const targetName = (matchedRaw || '').trim();
                const matchedCounter = findBestCounter(targetName);

                if (matchedCounter) {
                    const res = await executeWebMCPTool('update_counter', {
                        counterId: matchedCounter.id,
                        delta
                    });
                    const reply = res.message || `${delta > 0 ? 'Added' : 'Subtracted'} ${Math.abs(delta)} on ${matchedCounter.name}.`;
                    setLastResult({ tool: 'update_counter', message: reply });
                    speakResponse(reply);
                    return;
                }
            }

            // 5. Flexible Duration Intent: "20 misn of walkign" / "did 20 minutes of walking" / "walked 20m"
            const durationMatch = clean.match(/(\d+)\s*(?:min|minute|misn|m|hour|hr|h)\w*\s+(?:of\s+)?([a-z0-9\s'-]+)/i) ||
                                  clean.match(/(?:did|logged|completed|finished)\s+(\d+)\s*(?:min|minute|misn|m|hour|hr|h)\w*\s+(?:of\s+)?([a-z0-9\s'-]+)/i) ||
                                  clean.match(/([a-z0-9\s'-]+?)\s+(?:for\s+)?(\d+)\s*(?:min|minute|misn|m|hour|hr|h)\w*/i);

            if (durationMatch) {
                let mins = 0;
                let rawHabit = '';

                const part1 = durationMatch[1] || '';
                const part2 = durationMatch[2] || '';

                if (/^\d+$/.test(part1)) {
                    mins = parseInt(part1, 10);
                    rawHabit = part2.trim();
                } else if (/^\d+$/.test(part2)) {
                    rawHabit = part1.trim();
                    mins = parseInt(part2, 10);
                }

                if (/hour|hr|h$/i.test(durationMatch[0])) {
                    mins = mins * 60;
                }

                if (mins > 0 && rawHabit) {
                    const cleanKeyword = rawHabit.replace(/(ing|ed|s)$/, '').trim();
                    const finalHabit = findBestHabit(cleanKeyword);

                    const res = await executeWebMCPTool('auto_fill_habit', { habitName: finalHabit, durationMinutes: mins });
                    const reply = res.message || `Logged ${mins}m of ${finalHabit}.`;
                    setLastResult({ tool: 'auto_fill_habit', message: reply });
                    speakResponse(reply);
                    return;
                }
            }

            // 6. Direct Intent: "Finished [habit]" / "Completed [habit]" / "Mark [habit] done"
            const checkMatch = clean.match(/(?:checked\s+(?:up|off)|finished|done|completed|mark(?:ed)?)\s+(?:with\s+)?([a-z0-9\s'-]+?)(?:\s+(?:as\s+)?done)?$/i);
            if (checkMatch && checkMatch[1]) {
                const rawHabit = checkMatch[1].trim();
                const cleanKeyword = rawHabit.replace(/(ing|ed|s)$/, '').trim();
                const finalHabit = findBestHabit(cleanKeyword);

                const res = await executeWebMCPTool('auto_fill_habit', { habitName: finalHabit, durationMinutes: 0 });
                const reply = res.message || `Marked ${finalHabit} complete.`;
                setLastResult({ tool: 'auto_fill_habit', message: reply });
                speakResponse(reply);
                return;
            }

            // 7. Direct Intent: Quick Tasks
            if (/what(?:'s|\s+is)\s+left/i.test(clean) || /remaining\s+tasks/i.test(clean) || /quick\s+tasks/i.test(clean)) {
                const res = await executeWebMCPTool('read_quick_tasks', {});
                const pending = (res.tasks || []).filter((t: any) => !t.completed);
                const msg = pending.length > 0
                    ? `You have ${pending.length} tasks left: ${pending.slice(0, 3).map((t: any) => t.name).join(', ')}${pending.length > 3 ? ` and ${pending.length - 3} more.` : '.'}`
                    : `All caught up! No pending tasks.`;
                setLastResult({ tool: 'read_quick_tasks', message: msg });
                speakResponse(msg);
                return;
            }

            // Add Quick Task: "Add task buy milk" / "Create task read chapter 2"
            const addTaskMatch = clean.match(/(?:add|create)\s+task\s+([a-z0-9\s'-]+)/i);
            if (addTaskMatch && addTaskMatch[1]) {
                const taskName = addTaskMatch[1].trim();
                const res = await executeWebMCPTool('add_quick_task', { text: taskName });
                const reply = res.message || `Added task: "${taskName}".`;
                setLastResult({ tool: 'add_quick_task', message: reply });
                speakResponse(reply);
                return;
            }

            // 8. Safe AI Natural Language Fallback (ONLY if user provided a valid API key)
            const aiConfig: any = await loadAIConfig();

            const activeProfile = aiConfig.profiles?.find((p: any) => p.id === aiConfig.activeProfileId) || aiConfig.profiles?.[0];
            const userApiKey = activeProfile?.apiKey;

            if (userApiKey && userApiKey.trim().length > 15) {
                const profile = {
                    id: activeProfile.id || 'custom',
                    name: activeProfile.name || 'AI Assistant',
                    provider: activeProfile.provider || 'gemini',
                    model: activeProfile.model || 'gemini-3.8-flash',
                    apiKey: userApiKey.trim(),
                    customEndpoint: activeProfile.customEndpoint || ''
                };

                const mc = (window as any).modelContext || (navigator as any).modelContext;
                let currentAppState: any = {};
                if (mc) {
                    try {
                        const st = await mc.executeTool('read_app_state', {});
                        if (st && Array.isArray(st.content) && st.content[0]?.text) {
                            currentAppState = JSON.parse(st.content[0].text);
                        }
                    } catch {}
                }

                const llmResponse = await sendToProvider(
                    [{ role: 'user', content: text }],
                    currentAppState,
                    AI_TOOL_DEFINITIONS,
                    profile
                );

                if (llmResponse.type === 'tool_call' && llmResponse.toolCalls?.length > 0) {
                    const call = llmResponse.toolCalls[0]!;
                    const toolName = call.function.name;
                    const args = JSON.parse(call.function.arguments || '{}');
                    const toolRes = await executeWebMCPTool(toolName, args);
                    const msg = toolRes?.message || `Executed ${toolName} successfully.`;
                    setLastResult({ tool: toolName, message: msg });
                    speakResponse(msg);
                    return;
                } else if (llmResponse.message?.content) {
                    const reply = llmResponse.message.content.trim();
                    setLastResult({ tool: 'ai', message: reply });
                    speakResponse(reply);
                    return;
                }
            }

            // 9. Friendly, non-intrusive fallback (No fake key crashes!)
            const fallbackMsg = `Heard: "${text}". Try saying "What's lagging?", "Completed 20m of walking", or "Increment pushups".`;
            setLastResult({ tool: 'webmcp', message: fallbackMsg });
            speakResponse(fallbackMsg);

        } catch (err: any) {
            console.error("WebMCP Voice Error:", err);
            const errMsg = `WebMCP: ${err.message || 'Execution error'}`;
            setLastResult({ tool: 'error', message: errMsg });
            speakResponse(errMsg);
        } finally {
            hudTimeoutRef.current = setTimeout(() => {
                setShowHud(false);
            }, 8000);
        }
    }, [executeWebMCPTool, speakResponse]);

    const stopListeningAndProcess = useCallback(() => {
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        if (recognitionRef.current) {
            try { recognitionRef.current.stop(); } catch {}
        }
        const textToProcess = accumulatedTextRef.current.trim();
        if (textToProcess) {
            processVoiceIntent(textToProcess);
        } else {
            setStatus('idle');
        }
    }, [processVoiceIntent]);

    const cancelListening = () => {
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        if (recognitionRef.current) {
            try { recognitionRef.current.stop(); } catch {}
        }
        accumulatedTextRef.current = '';
        setTranscript('');
        setStatus('idle');
        setShowHud(false);
    };

    const toggleListening = () => {
        if (status === 'listening') {
            stopListeningAndProcess();
            return;
        }

        if (status === 'speaking') {
            window.speechSynthesis?.cancel();
            setStatus('idle');
            return;
        }

        // Pre-warm Web Audio/SpeechSynthesis on user gesture for iOS Safari compatibility
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            try {
                const warmUp = new SpeechSynthesisUtterance('');
                warmUp.volume = 0;
                window.speechSynthesis.speak(warmUp);
            } catch {}
        }

        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRec) {
            toast("Voice input is not available here. Use the Assistant (typed) instead.");
            return;
        }

        try {
            const recognition = new SpeechRec();
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.lang = 'en-US';

            accumulatedTextRef.current = '';
            setTranscript('');

            recognition.onstart = () => {
                setStatus('listening');
                setShowHud(true);
            };

            recognition.onresult = (event: any) => {
                let interim = '';
                let final = '';

                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    const res = event.results[i];
                    if (res.isFinal) {
                        final += res[0].transcript + ' ';
                    } else {
                        interim += res[0].transcript;
                    }
                }

                if (final) {
                    accumulatedTextRef.current += final;
                }

                const currentSpoken = (accumulatedTextRef.current + ' ' + interim).trim();
                setTranscript(currentSpoken);

                // Reset 3.5s silence timer on any speech detected
                if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
                silenceTimerRef.current = setTimeout(() => {
                    stopListeningAndProcess();
                }, SILENCE_TIMEOUT_MS);
            };

            recognition.onerror = (event: any) => {
                if (event.error !== 'no-speech') {
                    console.warn("Speech recognition notice:", event.error);
                }
                if (event.error === 'network' || event.error === 'not-allowed') {
                    setStatus('idle');
                }
            };

            recognition.onend = () => {
                if (statusRef.current === 'listening' && accumulatedTextRef.current.trim()) {
                    stopListeningAndProcess();
                } else if (statusRef.current === 'listening') {
                    setStatus('idle');
                }
            };

            recognitionRef.current = recognition;
            recognition.start();
        } catch (err: any) {
            console.error("Failed to start speech recognition:", err);
            setStatus('idle');
        }
    };

    useEffect(() => {
        return () => {
            if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
            if (recognitionRef.current) {
                try { recognitionRef.current.stop(); } catch {}
            }
            if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
            }
        };
    }, []);

    const isListening = status === 'listening';
    const isProcessing = status === 'processing';
    const isSpeaking = status === 'speaking';

    if (!SPEECH_SUPPORTED) return null;

    return (
        <div className="header-mic-wrap">
            {/* Header Mic Action Button */}
            <button
                type="button"
                className={`icon-btn header-mic-btn ${className || ''}`}
                onClick={toggleListening}
                style={isListening || isSpeaking || isProcessing ? {
                    background: isListening
                        ? 'color-mix(in srgb, var(--danger) 16%, transparent)'
                        : isSpeaking
                            ? 'color-mix(in srgb, var(--accent) 16%, transparent)'
                            : 'color-mix(in srgb, var(--money) 16%, transparent)',
                    borderColor: isListening ? 'var(--danger)' : isSpeaking ? 'var(--accent)' : 'var(--money)',
                    color: isListening ? 'var(--danger)' : isSpeaking ? 'var(--accent)' : 'var(--money)'
                } : undefined}
                title={
                    isListening
                        ? 'Listening... Tap Done when finished or pause for 3.5s'
                        : isSpeaking
                            ? 'Speaking response... Click to mute'
                            : 'Voice WebMCP: Tap and say "I did 20 mins of walking" or "What\'s lagging in Calisthenics?"'
                }
            >
                {isProcessing ? (
                    <Loader2 size={15} className="spin-animate" />
                ) : isSpeaking ? (
                    <Volume2 size={15} />
                ) : isListening ? (
                    <MicOff size={15} />
                ) : (
                    <Mic size={15} />
                )}
                <span className="header-btn-text">
                    {isListening ? 'Listening...' : isProcessing ? 'WebMCP...' : isSpeaking ? 'Speaking...' : 'Voice MCP'}
                </span>
            </button>

            {/* Floating WebMCP HUD Toast & Controls */}
            {showHud && (
                <div
                    style={{
                        position: 'absolute',
                        top: '125%',
                        right: 0,
                        zIndex: 9999,
                        background: 'rgba(16, 17, 22, 0.96)',
                        backdropFilter: 'blur(14px)',
                        border: '1px solid color-mix(in srgb, var(--ink) 18%, transparent)',
                        borderRadius: '12px',
                        padding: '12px 14px',
                        minWidth: '290px',
                        maxWidth: '380px',
                        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.7)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        animation: 'fadeIn 0.2s ease'
                    }}
                >
                    {/* Top bar with audio toggle and dismiss */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{
                                fontSize: '10px',
                                fontWeight: 'bold',
                                textTransform: 'uppercase',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                background: isListening ? 'color-mix(in srgb, var(--danger) 20%, transparent)' : 'rgba(59, 130, 246, 0.2)',
                                color: isListening ? 'var(--danger)' : '#60A5FA',
                                border: `1px solid ${isListening ? 'color-mix(in srgb, var(--danger) 40%, transparent)' : 'rgba(59, 130, 246, 0.4)'}`
                            }}>
                                {isListening ? '● Listening' : isProcessing ? 'Processing' : 'WebMCP Voice'}
                            </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <button
                                type="button"
                                onClick={toggleMute}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: isMuted ? 'var(--danger)' : 'var(--text-secondary)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    padding: '2px'
                                }}
                                title={isMuted ? 'Voice is Muted (Click to enable audio)' : 'Voice Audio is Active (Click to mute)'}
                            >
                                {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowHud(false)}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: 'var(--text-secondary)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    padding: '2px'
                                }}
                                title="Close HUD"
                            >
                                <X size={14} />
                            </button>
                        </div>
                    </div>

                    {/* Live Transcript Display */}
                    {isListening && (
                        <div style={{
                            fontSize: '12.5px',
                            color: '#E2E8F0',
                            lineHeight: 1.4,
                            background: 'color-mix(in srgb, var(--ink) 4%, transparent)',
                            padding: '8px 10px',
                            borderRadius: '6px',
                            border: '1px solid color-mix(in srgb, var(--ink) 8%, transparent)'
                        }}>
                            {transcript ? (
                                <span>🎙️ "{transcript}"</span>
                            ) : (
                                <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                    Speak naturally...
                                </span>
                            )}
                        </div>
                    )}

                    {/* Manual Stop & Submit button during listening */}
                    {isListening && (
                        <div style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
                            <button
                                type="button"
                                onClick={stopListeningAndProcess}
                                style={{
                                    flex: 1,
                                    padding: '5px 10px',
                                    borderRadius: '6px',
                                    background: 'var(--accent)',
                                    border: 'none',
                                    color: 'var(--on-accent)',
                                    fontWeight: 'bold',
                                    fontSize: '11.5px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '5px'
                                }}
                            >
                                <Check size={13} strokeWidth={3} /> Done Speaking
                            </button>
                            <button
                                type="button"
                                onClick={cancelListening}
                                style={{
                                    padding: '5px 10px',
                                    borderRadius: '6px',
                                    background: 'color-mix(in srgb, var(--ink) 8%, transparent)',
                                    border: '1px solid color-mix(in srgb, var(--ink) 15%, transparent)',
                                    color: 'var(--text-strong)',
                                    fontSize: '11.5px',
                                    cursor: 'pointer'
                                }}
                            >
                                Cancel
                            </button>
                        </div>
                    )}

                    {/* Result Card */}
                    {!isListening && lastResult && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <div style={{ fontSize: '13px', color: '#F1F5F9', lineHeight: 1.4, fontWeight: '500' }}>
                                {lastResult.message}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
