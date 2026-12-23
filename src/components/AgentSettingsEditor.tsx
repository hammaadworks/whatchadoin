import {useEffect, useState} from 'react';
import {loadAgentSettings, onAgentSettings, peekAgentSettings, saveAgentSettings, type AgentSettings} from '../services/agentSettings';
import {getAgentVault, webAiFolder} from '../services/agentVault';
import {storageManager} from '../services/storageManager';
import {clearDoNotReAdd} from '../features/ai/goalRescan';

/**
 * whatchadoin_ai's behaviour in Settings → AI (both surfaces): its name, custom instructions, write mode and the
 * private-memo switch. In Obsidian the same values also live in the plugin's settings tab (one stored value, D46).
 */
export default function AgentSettingsEditor() {
    const [s, setS] = useState<AgentSettings>(() => peekAgentSettings());
    useEffect(() => {
        void loadAgentSettings().then(setS);
        return onAgentSettings(setS);
    }, []);
    const vault = !!getAgentVault();
    const [skipped, setSkipped] = useState(() => storageManager.getState().settings.goalRescan?.doNotReAdd.length ?? 0);
    const [mic, setMic] = useState<{level: number; running: boolean; result: string}>({level: 0, running: false, result: ''});
    const runMicTest = async () => {
        setMic({level: 0, running: true, result: ''});
        let peak = 0;
        try {
            const {testMic} = await import('../features/talk/audio');
            await testMic(level => { peak = Math.max(peak, level); setMic(m => ({...m, level})); });
            setMic({level: 0, running: false, result: peak > 0.02 ? 'The microphone works here.' : 'The microphone opened but heard nothing. Speak while testing, or check the input device.'});
        } catch (err) {
            setMic({level: 0, running: false, result: err instanceof Error ? err.message : String(err)});
        }
    };
    const save = (patch: Partial<AgentSettings>) => void saveAgentSettings(patch).then(setS);

    return (<section className="wai-settings" aria-labelledby="wai-settings-title">
        <h3 id="wai-settings-title">{s.name}</h3>
        <label className="wai-field">
            <span>Name</span>
            <input type="text" defaultValue={s.name} key={`name-${s.name}`} placeholder="whatchadoin_ai" maxLength={60}
                   onBlur={e => { if (e.target.value.trim() !== s.name) save({name: e.target.value}); }}/>
        </label>
        <label className="wai-field">
            <span>Custom instructions</span>
            <small>{vault ? 'Added after your instruction files (set them in Obsidian → Settings → whatchadoin).' : 'How it should talk and what to know about you. Saved on this device only, never in your planner file.'}</small>
            <textarea rows={4} defaultValue={s.customInstructions} key={`ci-${s.customInstructions.length}`} placeholder="e.g. Keep answers short. My day starts after Fajr."
                      onBlur={e => { if (e.target.value !== s.customInstructions) save({customInstructions: e.target.value}); }}/>
        </label>
        <fieldset className="wai-field">
            <legend>Writing {vault ? 'notes' : 'memos'}</legend>
            <label className="wai-radio"><input type="radio" name="wai-mode" checked={s.mode === 'safe'} onChange={() => save({mode: 'safe'})}/>
                <span><b>Safe</b> (recommended): writes only in its own “{s.aiFolder ?? webAiFolder(s)}” folder. A change to any other {vault ? 'note' : 'memo'} becomes a proposal there for you to apply.</span></label>
            <label className="wai-radio"><input type="radio" name="wai-mode" checked={s.mode === 'direct'} onChange={() => save({mode: 'direct'})}/>
                <span><b>Direct</b>: may edit your {vault ? 'notes and memos' : 'memos'}; every change is logged with an Undo.</span></label>
        </fieldset>
        <label className="wai-radio">
            <input type="checkbox" checked={s.agentsReadPrivateMemos} onChange={e => save({agentsReadPrivateMemos: e.target.checked})}/>
            <span><b>Can read private memos</b>. Off: it may see a private memo’s name, never its text.</span>
        </label>
        <div className="wai-field">
            <span>Talk</span>
            <small>Talk uses a Gemini or OpenAI key from the list above (Claude has no live voice yet). Check the microphone works here:</small>
            <button type="button" className="ai-link-btn wai-secondary" onClick={() => void runMicTest()} disabled={mic.running}>{mic.running ? 'Listening for 5 seconds… say something' : 'Test microphone'}</button>
            {mic.running && <div className="wai-mic-meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(mic.level * 100)}><span style={{width: `${Math.round(mic.level * 100)}%`}}/></div>}
            {mic.result && <small role="status">{mic.result}</small>}
        </div>
        <div className="wai-field">
            <span>Goal rescan</span>
            <small>{skipped ? `${skipped} deleted goal${skipped > 1 ? 's are' : ' is'} never added again by “Rescan notes”.` : 'Goals you delete after a rescan added them are never added again.'}</small>
            {skipped > 0 && <button type="button" className="ai-link-btn wai-secondary" onClick={() => { clearDoNotReAdd(); setSkipped(0); }}>Clear the “do not re-add” list</button>}
        </div>
    </section>);
}
