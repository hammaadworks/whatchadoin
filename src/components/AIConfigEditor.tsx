
import {Plus, Trash2} from 'lucide-react';
import CopyBanner from './CopyBanner';

import type {AIConfig, AIProfile} from '../services/aiConfigStore';

export type {AIConfig, AIProfile};

const MODEL_HINTS: Record<string, string> = {
    anthropic: 'claude-opus-5-5',
    openai: 'gpt-4o',
    gemini: 'gemini-3.8-flash',
    openrouter: 'anthropic/claude-opus-5-5',
    groq: 'llama-3.3-70b-versatile',
    custom: 'model id',
};

const KEY_LOCATION_NOTE = (typeof window !== 'undefined' && (window as any).__WHATCHADOIN_HOST__)
    ? 'Saved in the plugin settings on this vault (.obsidian/plugins/whatchadoin/data.json), never in routine.json.'
    : 'Saved only in this browser, never in routine.json or a sync.';

interface AIConfigEditorProps {
    config: AIConfig;
    setConfig: (config: AIConfig) => void;
}

export default function AIConfigEditor({config, setConfig}: AIConfigEditorProps) {
    const activeProfile = config.profiles.find(p => p.id === config.activeProfileId) || config.profiles[0];

    const updateActiveProfile = (updates: Partial<AIProfile>) => {
        const newProfiles = config.profiles.map(p => p.id === activeProfile?.id ? {...p, ...updates} : p);
        setConfig({...config, profiles: newProfiles});
    };

    const addProfile = () => {
        const newId = 'profile-' + Date.now();
        const newProfile: AIProfile = {
            id: newId, name: 'New Profile', provider: 'openai', model: 'gpt-4o', apiKey: '', customEndpoint: ''
        };
        setConfig({
            activeProfileId: newId, profiles: [...config.profiles, newProfile]
        });
    };

    const deleteProfile = (id: string) => {
        if (config.profiles.length === 1) {
            alert("You must have at least one profile.");
            return;
        }
        const newProfiles = config.profiles.filter(p => p.id !== id);
        let newActiveId = config.activeProfileId;
        if (newActiveId === id) {
            newActiveId = newProfiles[0]?.id || "";
        }
        setConfig({
            activeProfileId: newActiveId, profiles: newProfiles
        });
    };

    return (<div 
        style={{display: 'flex', flexDirection: 'column', gap: '16px'}}
        onPaste={(e) => {
            try {
                const text = e.clipboardData.getData('text');
                const parsed = JSON.parse(text);
                if (parsed && parsed.profiles && Array.isArray(parsed.profiles)) {
                    e.preventDefault();
                    setConfig(parsed);
                }
            } catch {
                // Ignore non-JSON pastes or invalid configs
            }
        }}
    >
        <CopyBanner 
            title="Setup another device? Copy AI config. (Paste here to restore)"
            textToCopy={JSON.stringify(config)}
        />

        <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                <div style={{flex: 1}}>
                    <label style={{
                        display: 'block',
                        fontSize: '12px',
                        marginBottom: '8px',
                        color: 'var(--text-secondary)'
                    }}>Active Profile</label>
                    <select name="auto_field_3"
                        value={config.activeProfileId}
                        onChange={e => setConfig({...config, activeProfileId: e.target.value})}
                        style={{
                            width: '100%',
                            padding: '10px',
                            background: 'var(--bg)',
                            border: '1px solid var(--panel-border)',
                            color: 'var(--text-strong)',
                            borderRadius: '6px'
                        }}
                    >
                        {config.profiles.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}
                    </select>
                </div>
                <div style={{display: 'flex', gap: '4px', marginTop: '24px'}}>
                    <button type="button" onClick={addProfile} className="icon-btn" style={{
                        padding: '10px',
                        background: 'var(--bg)',
                        border: '1px solid var(--panel-border)',
                        borderRadius: '6px'
                    }} title="Add Profile">
                        <Plus size={16}/>
                    </button>
                    <button type="button" onClick={() => deleteProfile(activeProfile?.id || '')} className="icon-btn"
                            style={{
                                padding: '10px',
                                background: 'var(--bg)',
                                border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)',
                                borderRadius: '6px',
                                color: 'var(--danger)'
                            }} title="Delete Profile">
                        <Trash2 size={16}/>
                    </button>
                </div>
            </div>

            <div style={{
                background: 'color-mix(in srgb, var(--ink) 2%, transparent)',
                border: '1px solid var(--panel-border)',
                borderRadius: '8px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
            }}>
                <div>
                    <label style={{
                        display: 'block',
                        fontSize: '12px',
                        marginBottom: '8px',
                        color: 'var(--text-secondary)'
                    }}>Profile Name</label>
                    <input name="auto_field_4"
                        type="text"
                        value={activeProfile?.name}
                        onChange={e => updateActiveProfile({name: e.target.value})}
                        placeholder="e.g., Work OpenAI"
                        style={{
                            width: '100%',
                            padding: '10px',
                            background: 'var(--bg)',
                            border: '1px solid var(--panel-border)',
                            color: 'var(--text-strong)',
                            borderRadius: '6px'
                        }}
                    />
                </div>
                <div>
                    <label style={{
                        display: 'block',
                        fontSize: '12px',
                        marginBottom: '8px',
                        color: 'var(--text-secondary)'
                    }}>Provider</label>
                    <select name="auto_field_5"
                        value={activeProfile?.provider}
                        onChange={e => updateActiveProfile({provider: e.target.value})}
                        style={{
                            width: '100%',
                            padding: '10px',
                            background: 'var(--bg)',
                            border: '1px solid var(--panel-border)',
                            color: 'var(--text-strong)',
                            borderRadius: '6px'
                        }}
                    >
                        <option value="anthropic">Anthropic (Claude)</option>
                        <option value="openai">OpenAI</option>
                        <option value="gemini">Google Gemini</option>
                        <option value="openrouter">OpenRouter (any model)</option>
                        <option value="groq">Groq</option>
                        <option value="custom">Custom (OpenAI-compatible URL)</option>
                    </select>
                </div>

                {activeProfile?.provider === 'custom' && (<div>
                        <label style={{
                            display: 'block',
                            fontSize: '12px',
                            marginBottom: '8px',
                            color: 'var(--text-secondary)'
                        }}>Custom Endpoint URL</label>
                        <input name="auto_field_6"
                            type="text"
                            value={activeProfile?.customEndpoint || ''}
                            onChange={e => updateActiveProfile({customEndpoint: e.target.value})}
                            placeholder="https://your-api.com/v1/chat/completions"
                            style={{
                                width: '100%',
                                padding: '10px',
                                background: 'var(--bg)',
                                border: '1px solid var(--panel-border)',
                                color: 'var(--text-strong)',
                                borderRadius: '6px'
                            }}
                        />
                    </div>)}

                <div>
                    <label style={{
                        display: 'block',
                        fontSize: '12px',
                        marginBottom: '8px',
                        color: 'var(--text-secondary)'
                    }}>Model</label>
                    <input name="auto_field_7"
                        type="text"
                        value={activeProfile?.model}
                        onChange={e => updateActiveProfile({model: e.target.value})}
                        placeholder={MODEL_HINTS[activeProfile?.provider || ''] || 'model id'}
                        style={{
                            width: '100%',
                            padding: '10px',
                            background: 'var(--bg)',
                            border: '1px solid var(--panel-border)',
                            color: 'var(--text-strong)',
                            borderRadius: '6px'
                        }}
                    />
                </div>

                <div>
                    <label style={{
                        display: 'block',
                        fontSize: '12px',
                        marginBottom: '8px',
                        color: 'var(--text-secondary)'
                    }}>API Key</label>
                    <input name="auto_field_8"
                        type="password"
                        value={activeProfile?.apiKey}
                        onChange={e => updateActiveProfile({apiKey: e.target.value})}
                        autoComplete="off"
                        style={{
                            width: '100%',
                            padding: '10px',
                            background: 'var(--bg)',
                            border: '1px solid var(--panel-border)',
                            color: 'var(--text-strong)',
                            borderRadius: '6px'
                        }}
                    />
                    <p style={{fontSize: '12px', marginTop: '6px', color: 'var(--text-secondary)'}}>
                        {KEY_LOCATION_NOTE}
                    </p>
                </div>
            </div>
        </div>);
}

