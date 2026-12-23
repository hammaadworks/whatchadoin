import {Suspense, useEffect, useRef, useState} from 'react';
import {AudioLines, ChevronDown, FileLock2, FileText, Lock, LockOpen, PanelBottom, PanelRight, Send, X} from 'lucide-react';
import {dispatchAppEvent} from '../utils/events';
import {listModels, sendToProvider, type ChatMessage} from '../utils/aiProviders';
import {AI_CONFIG_EVENT, activeProfile as getActiveProfile, loadAIConfig, peekAIConfig, saveAIConfig, type AIConfig} from '../services/aiConfigStore';
import {loadAgentSettings, onAgentSettings, peekAgentSettings, saveAgentSettings, type AgentSettings} from '../services/agentSettings';
import {loadTurnContext} from '../features/ai/turnContext';
import {getAgentVault} from '../services/agentVault';
import {storageManager} from '../services/storageManager';
import {AI_TOOL_DEFINITIONS} from '../features/ai/toolDefinitions';
import {agentToolDefinitions} from '../features/ai/agentTools';
import {plannerSummary, systemPrompt, MAX_TOOL_ROUNDS} from '../features/ai/agentContext';
import {runTurn} from '../features/ai/agentLoop';
import {createToolRunner, type RunOutcome} from '../features/ai/aiToolRunner';
import {todayYmd} from '../utils/localDate';
import {friendlyError} from '../features/ai/friendlyError';
import {rescanGoals} from '../features/ai/goalRescan';
import {safeLazy} from '../utils/safeLazy';
import {tapAudioContext} from '../features/talk/audio'; // static: the context must be made inside the tap itself

const TalkView = safeLazy(() => import('../features/talk/TalkView'));

export type ExecuteTool = (name: string, args: Record<string, unknown>) => Promise<unknown>;

interface Props {
    executeTool: ExecuteTool;
    isPublicView: boolean;
}

/** whatchadoin_ai: the in-app AI (D124), docked right or bottom. Chat here; Talk opens over it (D123). */
export default function WhatchadoinAI({executeTool, isPublicView}: Props) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [outcomes, setOutcomes] = useState<Record<string, RunOutcome>>({});
    const [notice, setNotice] = useState<string | null>(null);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    /** Talk is open: its audio context, made in the Talk tap (iPhone). */
    const [talking, setTalking] = useState<{ctx: AudioContext | null} | null>(null);
    const [config, setConfigState] = useState<AIConfig>(() => peekAIConfig());
    const [agent, setAgent] = useState<AgentSettings>(() => peekAgentSettings());
    const publicRef = useRef(isPublicView);
    publicRef.current = isPublicView;
    const execRef = useRef(executeTool);
    execRef.current = executeTool;
    const listRef = useRef<HTMLDivElement>(null);
    const vault = !!getAgentVault();

    const setConfig = (next: AIConfig) => { setConfigState(next); void saveAIConfig(next); };
    const profile = getActiveProfile(config);

    useEffect(() => {
        void loadAIConfig().then(setConfigState);
        void loadAgentSettings().then(setAgent);
        const onCfg = (e: Event) => setConfigState((e as CustomEvent<AIConfig>).detail);
        window.addEventListener(AI_CONFIG_EVENT, onCfg);
        const off = onAgentSettings(setAgent);
        return () => { window.removeEventListener(AI_CONFIG_EVENT, onCfg); off(); };
    }, []);

    // First time a keyed profile is used, learn which models it offers, so the chip can switch between them.
    useEffect(() => {
        if (!profile.apiKey || profile.models?.length) return;
        let cancelled = false;
        listModels(profile).then((list) => {
            if (cancelled || !list.length) return;
            setConfig({...config, profiles: config.profiles.map((x) => (x.id === profile.id ? {...x, models: list} : x))});
        }).catch(() => { /* the chip still shows the current model */ });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profile.id, profile.apiKey]);

    useEffect(() => { listRef.current?.scrollTo({top: listRef.current.scrollHeight}); }, [messages, outcomes, isLoading]);

    const dock = (position: 'right' | 'bottom' | 'closed') => dispatchAppEvent('wcd:ai-dock', position);
    const openKeySettings = () => { dock('closed'); dispatchAppEvent('open_global_settings', 'ai'); };

    const handleSend = async () => {
        const text = input.trim();
        if (!text || isLoading) return;
        if (!profile.apiKey) { openKeySettings(); return; }
        const history: ChatMessage[] = [...messages, {role: 'user', content: text}];
        setMessages(history);
        setInput('');
        setNotice(null);
        setIsLoading(true);
        try {
            const {settings, instructions, insightsTarget} = await loadTurnContext();
            setAgent(settings);
            const tools = [...AI_TOOL_DEFINITIONS, ...agentToolDefinitions(vault)];
            const run = createToolRunner({
                executeTool: (n, a) => execRef.current(n, a),
                publicMode: publicRef.current,
                settings,
                rescanGoals: ({confirm}) => rescanGoals({profile, settings, publicMode: publicRef.current, confirmLarge: async () => confirm}),
            });
            const result = await runTurn(history, {
                // fresh planner state at every model call (A.4)
                send: (msgs, toolsOff) => sendToProvider(msgs, systemPrompt({
                    settings, instructions, vault, insightsTarget,
                    summary: plannerSummary(storageManager.getState(), todayYmd(), publicRef.current),
                }), tools, profile, {toolsOff}),
                run,
                onUpdate: (msgs, outs) => { setMessages(msgs); setOutcomes(prev => ({...prev, ...outs})); },
            });
            if (result.stopped) setNotice(`I stopped after ${MAX_TOOL_ROUNDS} tool steps. Ask again to continue.`);
        } catch (err) {
            setMessages(prev => [...prev, {role: 'assistant', content: friendlyError(String((err as Error)?.message || err))}]);
        } finally {
            setIsLoading(false);
        }
    };

    const toggleMode = () => void saveAgentSettings({mode: agent.mode === 'safe' ? 'direct' : 'safe'}).then(setAgent);
    const togglePrivate = () => void saveAgentSettings({agentsReadPrivateMemos: !agent.agentsReadPrivateMemos}).then(setAgent);
    const status = !profile.apiKey ? 'Needs an AI key' : 'Ready';
    const MANAGE = '__manage__';

    return (<div className="wai">
        <header className="wai-header">
            <div className="wai-title">
                <h1>{agent.name}</h1>
                <span className={`wai-status ${profile.apiKey ? 'is-ready' : ''}`} role="status" title={status} aria-label={status}/>
            </div>
            <label className="ai-model-picker" title="Choose which AI model answers">
                <span className="ai-model-picker-text">
                    <span className="ai-model-picker-name">{profile.name}</span>
                    <span className="ai-model-picker-model">{profile.apiKey ? (profile.model || 'default model') : 'needs a key'}</span>
                </span>
                <ChevronDown size={16} aria-hidden="true"/>
                <select aria-label="AI model" value={`${profile.id}::${profile.model}`} onChange={(e) => {
                    if (e.target.value === MANAGE) { openKeySettings(); return; }
                    const [id, ...rest] = e.target.value.split('::');
                    const model = rest.join('::');
                    setConfig({...config, activeProfileId: id!, profiles: config.profiles.map((p) => (p.id === id && model ? {...p, model} : p))});
                }}>
                    {config.profiles.map((p) => {
                        if (!p.apiKey) return <option key={p.id} value={`${p.id}::${p.model}`}>{p.name} · needs a key</option>;
                        const list = [...new Set([p.model, ...(p.models ?? [])].filter(Boolean))];
                        return <optgroup key={p.id} label={p.name}>{list.map((m) => <option key={m} value={`${p.id}::${m}`}>{m}</option>)}</optgroup>;
                    })}
                    <option value={MANAGE}>Add or change models…</option>
                </select>
            </label>
            <div className="wai-actions">
                <button type="button" className={`wai-chip ${agent.mode === 'direct' ? 'is-direct' : ''}`} onClick={toggleMode} aria-pressed={agent.mode === 'direct'}
                        title={agent.mode === 'safe' ? 'Safe mode: writes only in its own folder; other changes become proposals. Tap for Direct mode.' : 'Direct mode: may edit your notes, each change logged with Undo. Tap for Safe mode.'}>
                    {agent.mode === 'safe' ? <Lock size={14} aria-hidden="true"/> : <LockOpen size={14} aria-hidden="true"/>}
                    <span>{agent.mode === 'safe' ? 'Safe' : 'Direct'}</span>
                </button>
                <button type="button" className="wai-icon" onClick={togglePrivate} aria-pressed={agent.agentsReadPrivateMemos}
                        aria-label={agent.agentsReadPrivateMemos ? 'Private memos: readable. Tap to close them.' : 'Private memos: closed. Tap to let it read them.'}
                        title={agent.agentsReadPrivateMemos ? 'Can read private memos (tap to close them)' : 'Private memos closed (tap to open)'}>
                    {agent.agentsReadPrivateMemos ? <FileText size={18}/> : <FileLock2 size={18}/>}
                </button>
                <button type="button" className="wai-icon wai-dock-pos" onClick={() => dock('right')} aria-label="Dock to the right" title="Dock to the right"><PanelRight size={18}/></button>
                <button type="button" className="wai-icon wai-dock-pos" onClick={() => dock('bottom')} aria-label="Dock to the bottom" title="Dock to the bottom"><PanelBottom size={18}/></button>
                <button type="button" className="wai-icon" onClick={() => dock('closed')} aria-label={`Close ${agent.name}`} title="Close"><X size={18}/></button>
            </div>
        </header>

        <div className="wai-messages" ref={listRef} aria-live="polite">
            {messages.length === 0 && (
                <div className="wai-empty">
                    {profile.apiKey
                        ? <p>Ask in plain words, for example "add a 20 minute walk after Asr" or "what did I finish today?". Or tap Talk and say it.</p>
                        : <>
                            <p>Add a key from any AI provider (Claude, OpenAI, Gemini…) to start. It stays in this app's settings on your devices, never in your planner file.</p>
                            <button type="button" className="wai-primary" onClick={openKeySettings}>Add AI key</button>
                        </>}
                </div>
            )}
            {messages.map((msg, i) => {
                if (msg.role === 'system') return null;
                if (msg.role === 'tool') {
                    const o = outcomes[msg.tool_call_id || ''];
                    return <div key={i} className={`wai-action ${o && !o.ok ? 'is-error' : ''}`}>{o?.label ?? 'Done.'}</div>;
                }
                if (!msg.content) return null;
                return <div key={i} className={`wai-bubble ${msg.role === 'user' ? 'is-user' : ''}`}>{msg.content}</div>;
            })}
            {isLoading && <div className="wai-thinking">Working…</div>}
            {notice && <div className="wai-action is-error" role="status">{notice}</div>}
        </div>

        <div className="wai-compose">
            {/* Grows with the question (up to ~6 lines). Enter sends; Shift+Enter adds a line; IME composition never sends early. */}
            <textarea name="wai_input" rows={1} value={input}
                      ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; } }}
                      onChange={e => setInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void handleSend(); } }}
                      placeholder="Ask: plan my morning…" aria-label={`Ask ${agent.name}`}/>
            <button type="button" className="wai-talk-btn" onClick={() => setTalking({ctx: tapAudioContext()})} title="Talk hands free (Gemini or OpenAI key)"><AudioLines size={18} aria-hidden="true"/> Talk</button>
            <button type="button" className="wai-primary wai-send" onClick={() => void handleSend()} disabled={isLoading} aria-label="Send"><Send size={18} aria-hidden="true"/><span className="wai-btn-label">Send</span></button>
        </div>
        {talking && <Suspense fallback={null}><TalkView executeTool={(n, a) => execRef.current(n, a)} isPublicView={isPublicView} audioContext={talking.ctx} onClose={() => setTalking(null)}/></Suspense>}
    </div>);
}
