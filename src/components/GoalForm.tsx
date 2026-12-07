import ColorSwatchPicker from './ColorSwatchPicker';
import React from 'react';
import {Copy, Globe, Star, Target, Wallet} from 'lucide-react';
import type {GoalCategory} from '../utils/goalTransfer';
import {useCurrency} from '../hooks/useCurrency';
import CurrencyAmountInput from './CurrencyAmountInput';
import {getVaultMemos} from '../services/vaultMemos';

export interface GoalFormState {
    name: string;
    color: string;
    desc: string;
    cost?: string | number;
    isPublic?: boolean;
    category?: GoalCategory;
    noteLink?: string;
}

export interface GoalFormProps {
    formData: GoalFormState;
    setFormData: (data: GoalFormState) => void;
    onSubmit: (e: React.SyntheticEvent) => void;
    onCancel: () => void;
    onDelete?: () => void;
    onDuplicate?: () => void;
    isEditing: boolean;
    colorError: string;
    setColorError: (error: string) => void;
    requireCost?: boolean;
    currentCategory?: GoalCategory;
}

export default function GoalForm({
                                     formData,
                                     setFormData,
                                     onSubmit,
                                     onCancel,
                                     onDelete,
                                     onDuplicate,
                                     isEditing,
                                     colorError,
                                     setColorError,
                                     requireCost,
                                     currentCategory
                                 }: GoalFormProps) {
    const { currency, currencySymbol } = useCurrency();

    const targetCategory = formData.category || currentCategory || 'life';
    const isCostRequired = targetCategory === 'money' || Boolean(requireCost);
    const isMoved = isEditing && currentCategory && targetCategory !== currentCategory;
    const targetCatLabel = targetCategory.charAt(0).toUpperCase() + targetCategory.slice(1);

    let submitLabel = 'Save';
    if (isEditing) {
        submitLabel = isMoved ? `Move to ${targetCatLabel}` : 'Update';
    } else if (currentCategory && targetCategory !== currentCategory) {
        submitLabel = `Save to ${targetCatLabel}`;
    }

    const parsedCost = formData.cost !== undefined && formData.cost !== null && String(formData.cost).trim() !== ''
        ? parseFloat(String(formData.cost).replace(/,/g, ''))
        : NaN;
    const isCostValid = !isNaN(parsedCost) && parsedCost >= 0;
    const isDuplicateDisabled = !formData.name?.trim() || (isCostRequired && !isCostValid);
    const isSubmitDisabled = !!colorError || !formData.name?.trim() || (isCostRequired && !isCostValid);

    return (<form onSubmit={onSubmit} className="modal-form-layout">
            <div className="modal-form-content">
                {/* Category Selector */}
                <div>
                    <label style={{
                        fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px'
                    }}>Category</label>
                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px'}}>
                        {([{key: 'life' as const, label: 'Life', icon: Star, color: 'var(--accent)'}, {
                            key: 'routine' as const,
                            label: 'Routine',
                            icon: Target,
                            color: '#3b82f6'
                        }, {
                            key: 'money' as const,
                            label: 'Money',
                            icon: Wallet,
                            color: 'var(--accent)'
                        }]).map(cat => {
                            const isSelected = targetCategory === cat.key;
                            return (<button
                                    key={cat.key}
                                    type="button"
                                    onClick={() => setFormData({...formData, category: cat.key})}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '6px',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        fontSize: '13px',
                                        fontWeight: isSelected ? 600 : 400,
                                        border: isSelected ? `2px solid ${cat.color}` : '1px solid var(--border)',
                                        background: isSelected ? `${cat.color}25` : 'var(--surface-light)',
                                        color: isSelected ? 'var(--text-strong)' : 'var(--text-secondary)',
                                        cursor: 'pointer',
                                        transition: 'all 0.15s ease'
                                    }}
                                >
                                    <cat.icon size={14} color={isSelected ? cat.color : 'currentColor'}/>
                                    <span>{cat.label}</span>
                                </button>);
                        })}
                    </div>
                </div>

                <div>
                    <label style={{
                        fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px'
                    }}>Goal Name</label>
                    <input name="auto_field_10"
                           type="text" placeholder="e.g. Write a Book" value={formData.name || ''}
                           onChange={(e) => setFormData({...formData, name: e.target.value})}
                           style={{width: '100%'}}
                           required
                    />
                </div>
                <div>
                    <label style={{
                        fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px'
                    }}>
                        {targetCategory === 'money' ? 'Target Cost' : 'Estimated Cost'} ({currencySymbol}) {isCostRequired ? <span style={{color: 'var(--danger)'}}>*</span> :
                        <span style={{fontWeight: 400, color: 'var(--text-secondary)'}}>(optional)</span>}
                    </label>
                    <CurrencyAmountInput
                        name="auto_field_11"
                        placeholder={isCostRequired ? `e.g. 50,000 (required for money)` : `e.g. 50,000`}
                        value={formData.cost ?? ''}
                        onChange={(valStr) => setFormData({...formData, cost: valStr})}
                        required={isCostRequired}
                        currency={currency}
                        showWords={true}
                    />
                </div>
                <div>
                    <label style={{
                        fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px'
                    }}>Goal Description <span style={{fontWeight: 400, color: 'var(--text-secondary)'}}>(optional)</span></label>
                    <textarea name="auto_field_12"
                              placeholder="Add more details about this goal..." value={formData.desc || ''}
                              onChange={(e) => setFormData({...formData, desc: e.target.value})}
                              style={{width: '100%', minHeight: '120px', resize: 'vertical'}}
                    />
                </div>
                {formData.noteLink !== undefined && <NoteLinkField value={formData.noteLink}
                                                                  onChange={(noteLink) => setFormData({...formData, noteLink})}/>}
                <div>
                    <label style={{
                        fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '8px'
                    }}>
                        Theme Color
                        {colorError && <span style={{color: 'var(--danger)', marginLeft: '8px'}}>{colorError}</span>}
                    </label>
                    <ColorSwatchPicker value={formData.color || ''} onChange={color => { setColorError(''); setFormData({...formData, color}); }}/>
                </div>

                <div style={{display: 'flex', alignItems: 'center', gap: '8px', marginTop: '16px', cursor: 'pointer'}}
                     onClick={() => setFormData({...formData, isPublic: !formData.isPublic})}>
                    <span style={{
                        fontSize: '13px',
                        color: !formData.isPublic ? 'var(--text-strong)' : 'var(--text-secondary)',
                        fontWeight: !formData.isPublic ? 600 : 400,
                        opacity: 1
                    }}>Private</span>
                    <label className="ios-switch" onClick={(e) => e.stopPropagation()}>
                        <input
                            type="checkbox"
                            id="goal-public"
                            aria-label="Visible to others (public)"
                            checked={!!formData.isPublic}
                            onChange={(e) => setFormData({...formData, isPublic: e.target.checked})}
                        />
                        <span className="ios-slider"></span>
                    </label>
                    <span style={{
                        fontSize: '13px',
                        color: formData.isPublic ? 'var(--success)' : 'var(--text-secondary)',
                        fontWeight: formData.isPublic ? 600 : 400,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        opacity: formData.isPublic ? 1 : 0.6
                    }}>
                    <Globe size={13}/> Public (Visible to others)
                </span>
                </div>
            </div>

            <div className="modal-form-actions" style={{flexWrap: 'wrap'}}>
                {isEditing && onDelete && (<button type="button" onClick={onDelete} style={{
                        flex: '1 1 calc(50% - 4px)',
                        background: 'var(--danger)',
                        color: 'var(--on-danger)',
                        border: 'none',
                        padding: '10px 0',
                        borderRadius: '6px',
                        fontWeight: '500',
                        cursor: 'pointer'
                    }}>Delete</button>)}
                {isEditing && onDuplicate && (<button
                        type="button"
                        onClick={onDuplicate}
                        disabled={isDuplicateDisabled}
                        style={{
                            flex: '1 1 calc(50% - 4px)',
                            background: 'var(--surface-light)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--border)',
                            padding: '10px 0',
                            borderRadius: '6px',
                            fontWeight: '500',
                            cursor: isDuplicateDisabled ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            opacity: isDuplicateDisabled ? 0.5 : 1
                        }}
                    >
                        <Copy size={14}/> Duplicate
                    </button>)}
                <button type="button" onClick={onCancel} className="secondary" style={{
                    flex: isEditing ? '1 1 calc(40% - 4px)' : '1 1 80px',
                    padding: '10px 0',
                    borderRadius: '6px',
                    fontWeight: '500'
                }}>Cancel
                </button>
                <button
                    type="submit"
                    className="primary"
                    disabled={isSubmitDisabled}
                    style={{
                        flex: isEditing ? '2 1 calc(60% - 4px)' : '2 1 120px',
                        padding: '10px 12px',
                        borderRadius: '6px',
                        fontWeight: 'bold',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                    }}
                >
                    {submitLabel}
                </button>
            </div>
        </form>);
}

/** The goal's note in the vault: the app keeps status and amounts, the note keeps the why and the plan (one truth each). */
function NoteLinkField({value, onChange}: { value: string; onChange: (v: string) => void }) {
    const vault = getVaultMemos();
    const label = <label style={{fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px'}}>
        Linked note <span style={{fontWeight: 400}}>(optional: the why and plan live there, not copied here)</span></label>;
    if (!vault) {
        return <div>{label}
            <input type="text" placeholder="wiki/goals/My Goal.md" value={value}
                   onChange={(e) => onChange(e.target.value)} style={{width: '100%'}}/></div>;
    }
    return <div>{label}
        <div style={{display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap'}}>
            <span style={{flex: '1 1 160px', fontSize: '13px', overflowWrap: 'anywhere', color: value ? 'var(--text-primary)' : 'var(--text-secondary)'}}>
                {value ? value.replace(/\.md$/, '') : 'No note linked'}
            </span>
            <button type="button" className="secondary" onClick={async () => {
                const picked = await vault.pick(null);
                if (picked) onChange(picked);
            }}>{value ? 'Change' : 'Link a note'}</button>
            {value && <button type="button" className="secondary" onClick={() => onChange('')}>Unlink</button>}
        </div>
    </div>;
}
