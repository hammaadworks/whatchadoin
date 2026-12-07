import {useEffect, useRef, useState} from 'react';
import {listModels, sendToProvider} from '../utils/aiProviders';
import {ChevronDown, ExternalLink, PanelBottom, PanelRight, Send, Settings, X} from 'lucide-react';
import AIConfigEditor from './AIConfigEditor';
import {AI_CONFIG_EVENT, activeProfile as getActiveProfile, loadAIConfig, peekAIConfig, saveAIConfig, type AIConfig} from '../services/aiConfigStore';
import {AI_TOOL_DEFINITIONS as TOOLS} from '../features/ai/toolDefinitions';
import {getVaultMemos} from '../services/vaultMemos';

export default function AIAgentApp({isDocked = false}: { isDocked?: boolean }) {
    const [appState, setAppState] = useState<any>(null);
    const appStateRef = useRef<any>(null);
    /** Section 38: where the journal lives and where the user wants its insights saved (plugin settings). */
    const journalRef = useRef<{folder: string; saveInsightsTo: string} | null>(null);
    useEffect(() => {
        void getVaultMemos()?.config().then(c => {
            journalRef.current = {folder: c.journalFolder || '', saveInsightsTo: c.insightsTarget || ''};
        }, () => {});
    }, []);
    const [messages, setMessages] = useState<any[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const channelRef = useRef<BroadcastChannel | null>(null);
    const pendingResolvers = useRef<Record<string, (value: any) => void>>({});

    const inHost = typeof window !== 'undefined' && !!(window as unknown as { __WHATCHADOIN_HOST__?: unknown }).__WHATCHADOIN_HOST__;
    const changeDock = (position: string) => {
        if (isDocked) window.dispatchEvent(new CustomEvent('wcd:ai-dock', {detail: position}));
        if (channelRef.current) {
            channelRef.current.postMessage({type: 'DOCK_COMMAND', payload: position});
        }
        // If we are currently popped out (not docked) and want to dock or close, close this window
        if (!isDocked && (position === 'right' || position === 'bottom' || position === 'closed')) {
            window.close();
        }
    };

    // Docked: close the panel and open the app's Settings on the AI tab.
    const openKeySettings = () => {
        window.dispatchEvent(new CustomEvent('wcd:ai-dock', {detail: 'closed'}));
        window.dispatchEvent(new CustomEvent('open_global_settings', {detail: 'ai'}));
    };

    const [config, setConfigState] = useState<AIConfig>(() => peekAIConfig());
    const setConfig = (next: AIConfig) => {
        setConfigState(next);
        void saveAIConfig(next);
    };
    const currentProfile = getActiveProfile(config);
    const MANAGE = '__manage__';
    const openManage = () => { if (isDocked) openKeySettings(); else setShowSettings(true); };
    // First time a keyed profile is used, learn which models it offers, so the chip can switch between them.
    useEffect(() => {
        const p = currentProfile;
        if (!p.apiKey || p.models?.length) return;
        let cancelled = false;
        listModels(p).then((list) => {
            if (cancelled || !list.length) return;
            setConfig({...config, profiles: config.profiles.map((x) => (x.id === p.id ? {...x, models: list} : x))});
        }).catch(() => { /* the chip still shows the current model */ });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentProfile.id, currentProfile.apiKey]);
    useEffect(() => {
        void loadAIConfig().then(setConfigState);
    }, []);
    const [showSettings, setShowSettings] = useState(!isDocked);

    useEffect(() => {
        const handleConfigUpdate = (e: any) => {
            setConfigState(e.detail);
        };
        window.addEventListener(AI_CONFIG_EVENT, handleConfigUpdate as EventListener);
        return () => window.removeEventListener(AI_CONFIG_EVENT, handleConfigUpdate as EventListener);
    }, []);

    useEffect(() => {
        const bc = new BroadcastChannel('whatchadoin_ai_channel');
        channelRef.current = bc;

        bc.onmessage = (event) => {
            const data = event.data;
            if (data.type === 'STATE_UPDATE') {
                setAppState(data.payload);
                appStateRef.current = data.payload;
            } else if (data.type === 'TOOL_RESULT') {
                const {callId, status, error, message, result} = data;
                if (pendingResolvers.current[callId]) {
                    pendingResolvers.current[callId]({status, error, message: message || result?.message, result});
                    delete pendingResolvers.current[callId];
                }
            }
        };

        // Request initial state
        bc.postMessage({type: 'PING'});

        return () => bc.close();
    }, []);

    const handleSend = async () => {
        if (!input.trim()) return;
        const activeProfile = getActiveProfile(config);
        if (!activeProfile.apiKey) {
            if (!isDocked) setShowSettings(true);
            else openKeySettings();
            return;
        }

        const newUserMsg = {role: 'user', content: input};
        const currentMsgs = [...messages, newUserMsg];
        setMessages(currentMsgs);
        setInput('');
        setIsLoading(true);

        try {
            await processLLMLoop(currentMsgs);
        } catch (err: any) {
            setMessages(prev => [...prev, {role: 'assistant', content: friendlyError(String(err?.message || err))}]);
        } finally {
            setIsLoading(false);
        }
    };

    const processLLMLoop = async (currentMsgs: any[]) => {
        const activeProfile = getActiveProfile(config);
        const currentAppState = {...(appStateRef.current || appState), journal: journalRef.current || {saveInsightsTo: ''}};
        const response = await sendToProvider(currentMsgs, currentAppState, TOOLS, activeProfile);

        if (response.type === 'tool_call') {
            const assistantMsg = response.message;
            setMessages(prev => [...prev, assistantMsg]);

            const toolResultsMsgs = [];

            for (const call of response.toolCalls) {
                const callId = call.id;
                const toolName = call.function.name;
                const args = JSON.parse(call.function.arguments);

                // Broadcast execution
                const resultPromise = new Promise(resolve => {
                    pendingResolvers.current[callId] = resolve;
                });

                channelRef.current?.postMessage({
                    type: 'TOOL_EXECUTION', tool: toolName, args, callId
                });

                // Wait for result from main tab
                const result = await resultPromise as any;
                let contentStr = '';
                if (result.status === 'success') {
                    if (result.result !== undefined) {
                        contentStr = typeof result.result === 'object' ? JSON.stringify(result.result) : String(result.result);
                    } else if (result.message) {
                        contentStr = result.message;
                    } else {
                        contentStr = 'Action executed successfully.';
                    }
                } else {
                    contentStr = `Error: ${result.error}`;
                }

                toolResultsMsgs.push({
                    role: 'tool', tool_call_id: callId, content: contentStr
                });
            }

            // Add tool results to history and call LLM again
            const nextMsgs = [...currentMsgs, assistantMsg, ...toolResultsMsgs];
            setMessages(nextMsgs);
            await processLLMLoop(nextMsgs); // Recurse

        } else {
            // Normal text response
            setMessages(prev => [...prev, response.message]);
        }
    };

    return (<div
        style={{display: 'flex', height: '100vh', background: 'var(--bg)', color: 'var(--text-strong)', fontFamily: 'system-ui'}}>
        {/* Sidebar Settings */}
        <div style={{
            width: showSettings ? '300px' : '0',
            transition: 'width 0.3s',
            overflow: 'hidden',
            background: 'var(--panel-bg)',
            borderRight: '1px solid var(--panel-border)'
        }}>
            <div style={{padding: '24px', width: '300px'}}>
                <h2 style={{
                    fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '24px'
                }}>
                    <Settings size={20}/> AI Config
                </h2>

                <AIConfigEditor config={config} setConfig={setConfig}/>
            </div>
        </div>

        {/* Main Chat Area */}
        <div style={{flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0}}>
            <header className="ai-panel-header" style={{
                padding: '16px 24px',
                gap: '8px',
                background: 'var(--panel-bg)',
                borderBottom: '1px solid var(--panel-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between'
            }}>
                <div style={{display: 'flex', alignItems: 'center', gap: '12px'}}>
                    {!isDocked && (<button type="button" aria-label="Assistant settings" onClick={() => setShowSettings(!showSettings)} style={{
                        background: 'transparent', border: 'none', color: 'var(--text-strong)', cursor: 'pointer'
                    }}>
                        <Settings size={20}/>
                    </button>)}
                    <h1 style={{fontSize: '18px', margin: 0, whiteSpace: 'nowrap'}}>Assistant</h1>
                    {/* Green only when it can actually answer: planner loaded AND a key on the chosen model. */}
                    {(() => {
                        const status = !appState ? 'Waiting for your planner' : !currentProfile.apiKey ? 'Needs an AI key' : 'Ready';
                        const color = !appState ? 'var(--danger)' : !currentProfile.apiKey ? 'var(--text-3, var(--text-secondary))' : 'var(--accent)';
                        return <span className="ai-status-dot" role="status" title={status} aria-label={status} style={{background: color}}/>;
                    })()}
                </div>
                <label className="ai-model-picker" title="Choose which AI model answers">
                    <span className="ai-model-picker-text">
                        <span className="ai-model-picker-name">{currentProfile.name}</span>
                        <span className="ai-model-picker-model">{currentProfile.apiKey ? (currentProfile.model || 'default model') : 'needs a key'}</span>
                    </span>
                    <ChevronDown size={16} aria-hidden="true"/>
                    <select
                        aria-label="AI model"
                        value={`${currentProfile.id}::${currentProfile.model}`}
                        onChange={(e) => {
                            if (e.target.value === MANAGE) { openManage(); return; }
                            const [id, ...rest] = e.target.value.split('::');
                            const model = rest.join('::');
                            setConfig({
                                ...config,
                                activeProfileId: id!,
                                profiles: config.profiles.map((p) => (p.id === id && model ? {...p, model} : p)),
                            });
                        }}
                    >
                        {config.profiles.map((p) => {
                            if (!p.apiKey) return <option key={p.id} value={`${p.id}::${p.model}`}>{p.name} · needs a key</option>;
                            const list = [...new Set([p.model, ...(p.models ?? [])].filter(Boolean))];
                            return (
                                <optgroup key={p.id} label={p.name}>
                                    {list.map((m) => <option key={m} value={`${p.id}::${m}`}>{m}</option>)}
                                </optgroup>
                            );
                        })}
                        <option value={MANAGE}>Add or change models…</option>
                    </select>
                </label>
                <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                    <button className="ai-dock-pos" onClick={() => changeDock('right')} style={{
                        background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer'
                    }} title="Dock to Right">
                        <PanelRight size={18}/>
                    </button>
                    <button className="ai-dock-pos" onClick={() => changeDock('bottom')} style={{
                        background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer'
                    }} title="Dock to Bottom">
                        <PanelBottom size={18}/>
                    </button>
                    {!inHost && <button onClick={() => changeDock('popped_out')} style={{
                        background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer'
                    }} title="Pop Out into Window">
                        <ExternalLink size={18}/>
                    </button>}
                    <button type="button" aria-label="Close assistant" onClick={() => changeDock('closed')} style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        marginLeft: '12px'
                    }} title="Close">
                        <X size={18}/>
                    </button>
                </div>
            </header>

            <div style={{
                flex: 1, overflowY: 'auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px'
            }}>
                {messages.length === 0 && (
                    <div style={{margin: 'auto', maxWidth: '320px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.5}}>
                        {getActiveProfile(config).apiKey
                            ? <>Ask in plain words, for example "add a 20 minute walk after Asr" or "what did I finish today?". Changes are saved to your planner.</>
                            : <>
                                <p style={{margin: '0 0 12px'}}>Add a key from any AI provider (Claude, OpenAI, Gemini…) to start. It stays in this app's settings on your devices, never in your planner file.</p>
                                {isDocked
                                    ? <button type="button" style={{margin: "0 auto"}} onClick={openKeySettings}>Add AI key</button>
                                    : <button type="button" style={{margin: "0 auto"}} onClick={() => setShowSettings(true)}>Add AI key</button>}
                            </>}
                    </div>
                )}
                {messages.filter(m => m.role !== 'system').map((msg, i) => (<div key={i} style={{
                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '70%'
                }}>
                    {msg.role === 'tool' ? (<div style={{
                        fontSize: '12px', color: 'var(--text-secondary)', fontStyle: 'italic', padding: '8px'
                    }}>
                        ⚙️ Tool executed: {msg.content}
                    </div>) : msg.role === 'assistant' && msg.tool_calls ? (<div style={{
                        fontSize: '12px',
                        color: '#60a5fa',
                        padding: '8px',
                        background: 'rgba(96, 165, 250, 0.1)',
                        borderRadius: '4px'
                    }}>
                        Working: {(Array.isArray(msg.tool_calls) ? msg.tool_calls : []).map((tc: any) => tc.function?.name || 'tool').join(', ')}...
                    </div>) : (<div style={{
                        padding: '12px 16px',
                        background: msg.role === 'user' ? 'var(--accent)' : 'var(--panel-bg)',
                        color: msg.role === 'user' ? 'var(--on-accent)' : 'var(--text-strong)',
                        borderRadius: '12px',
                        border: msg.role === 'user' ? 'none' : '1px solid var(--panel-border)'
                    }}>
                        {msg.content}
                    </div>)}
                </div>))}
                {isLoading &&
                    <div style={{alignSelf: 'flex-start', padding: '12px', color: 'var(--text-secondary)'}}>Agent is
                        thinking...</div>}
            </div>

            <div className="ai-panel-compose" style={{padding: '24px', borderTop: '1px solid var(--panel-border)', background: 'var(--bg)'}}>
                <div style={{display: 'flex', gap: '12px', maxWidth: '800px', margin: '0 auto', alignItems: 'flex-end'}}>
                    {/* Grows with the question (up to ~6 lines, then scrolls) so a long ask stays readable.
                        Enter sends; Shift+Enter adds a line; an IME composition never sends early. */}
                    <textarea name="auto_field_2"
                           rows={1}
                           value={input}
                           ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; } }}
                           onChange={e => setInput(e.target.value)}
                           onKeyDown={e => {
                               if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleSend(); }
                           }}
                           placeholder="Ask: plan my morning, add a habit…"
                           aria-label="Ask the assistant"
                           style={{
                               flex: 1,
                               minWidth: 0,
                               padding: '12px 16px',
                               background: 'var(--panel-bg)',
                               border: '1px solid var(--panel-border)',
                               color: 'var(--text-strong)',
                               borderRadius: '8px',
                               fontSize: '15px',
                               lineHeight: 1.4,
                               resize: 'none',
                               maxHeight: '160px',
                               overflowY: 'auto',
                               fontFamily: 'inherit'
                           }}
                    />
                    <button
                        onClick={handleSend}
                        disabled={isLoading || !appState}
                        style={{
                            padding: '0 20px',
                            minHeight: '46px',
                            flexShrink: 0,
                            background: 'var(--accent)',
                            color: 'var(--on-accent)',
                            border: 'none',
                            borderRadius: '8px',
                            cursor: (isLoading || !appState) ? 'not-allowed' : 'pointer',
                            opacity: (isLoading || !appState) ? 0.5 : 1,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontWeight: 'bold'
                        }}
                    >
                        <Send size={18}/> Send
                    </button>
                </div>
            </div>
        </div>
    </div>);
}

/** Provider errors in plain words, with the next step. The raw text stays in the console. */
function friendlyError(raw: string): string {
    console.error('[whatchadoin AI]', raw);
    if (/\b(503|529)\b|UNAVAILABLE|overloaded|high demand/i.test(raw)) return 'This model is busy right now. Tap Send again, or pick another model at the top.';
    if (/\b429\b|quota|rate.?limit|RESOURCE_EXHAUSTED/i.test(raw)) return 'Too many requests for this key or plan. Wait a minute, or pick another model at the top.';
    if (/\b(401|403)\b|api key|invalid.*key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(raw) && !/No API key/.test(raw)) return 'The provider rejected the key. Check it in AI Config (tap the model name at the top → Add or change models).';
    if (/\b404\b|not found|does not exist/i.test(raw)) return 'That model name was not found. Pick another model at the top, or fix its name in Add or change models.';
    if (/No API key/.test(raw)) return 'This model has no key yet. Tap the model name at the top → Add or change models.';
    if (/Failed to fetch|NetworkError|network/i.test(raw)) return 'No connection. Check your internet and tap Send again.';
    return raw.length > 240 ? raw.slice(0, 240) + '…' : raw;
}
