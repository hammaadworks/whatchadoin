import React, { useState, useEffect } from 'react';
import BaseModal from '../BaseModal';
import type { Habit, HabitExperience, MediaType } from '../../types/routine';
import { Camera, Video, Link2, Share2, Star, Trash2, Check, ExternalLink } from 'lucide-react';

interface HabitExperienceModalProps {
    isOpen: boolean;
    onClose: () => void;
    habit: Habit | null;
    dateStr: string;
    experience?: HabitExperience;
    onSave: (dateStr: string, habitId: string, experience: HabitExperience) => void;
    onDelete?: (dateStr: string, habitId: string) => void;
}

export function detectMediaType(url: string): MediaType {
    if (!url || typeof url !== 'string') return 'link';
    const clean = url.trim().toLowerCase();

    if (clean.includes('youtube.com') || clean.includes('youtu.be') || clean.includes('loom.com') || /\.(mp4|mov|webm|m4v)(\?.*)?$/i.test(clean)) {
        return 'video';
    }
    if (clean.includes('instagram.com') || clean.includes('tiktok.com') || clean.includes('twitter.com') || clean.includes('x.com')) {
        return 'social';
    }
    if (/\.(jpe?g|png|gif|webp|svg|avif)(\?.*)?$/i.test(clean) || clean.startsWith('data:image/')) {
        return 'image';
    }
    return 'link';
}

export default function HabitExperienceModal({
    isOpen,
    onClose,
    habit,
    dateStr,
    experience,
    onSave,
    onDelete
}: HabitExperienceModalProps) {
    const [note, setNote] = useState('');
    const [mediaUrl, setMediaUrl] = useState('');
    const [mediaType, setMediaType] = useState<MediaType>('link');
    const [rating, setRating] = useState<number>(5);

    useEffect(() => {
        if (isOpen && habit) {
            setNote(experience?.note || '');
            setMediaUrl(experience?.mediaUrl || '');
            setMediaType(experience?.mediaType || (experience?.mediaUrl ? detectMediaType(experience.mediaUrl) : 'link'));
            setRating(experience?.rating || 5);
        }
    }, [isOpen, habit, experience]);

    const handleUrlChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setMediaUrl(val);
        if (val) {
            setMediaType(detectMediaType(val));
        }
    };

    const handleSave = () => {
        if (!habit) return;
        const finalMediaType = mediaUrl.trim() ? (mediaType || detectMediaType(mediaUrl)) : undefined;
        const entry: HabitExperience = {
            note: note.trim() || undefined,
            mediaUrl: mediaUrl.trim() || undefined,
            mediaType: finalMediaType,
            rating: rating > 0 ? rating : undefined,
            recordedAt: new Date().toISOString()
        };
        onSave(dateStr, habit.id, entry);
        onClose();
    };

    const handleDelete = () => {
        if (!habit || !onDelete) return;
        onDelete(dateStr, habit.id);
        onClose();
    };

    if (!habit) return null;

    return (
        <BaseModal isOpen={isOpen} onClose={onClose} title={`Experience: ${habit.name}`} maxWidth="520px" bodyClassName="modal-body-fixed-footer">
            {/* Same layout as the goal and habit forms: scrolling content, sticky action row. */}
            <div className="modal-form-layout">
            <div className="modal-form-content">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: 'var(--text-secondary)', fontSize: '13px' }}>
                    <span>Date: <strong style={{ color: 'var(--text-primary)' }}>{dateStr}</strong></span>
                    {experience?.recordedAt && (
                        <span>Logged: {new Date(experience.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    )}
                </div>

                {/* Rating / Satisfaction */}
                <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                        Session Energy & Quality
                    </label>
                    {/* One clear choice: the picked score is the only highlighted pill; stars show the scale up to it. */}
                    <div role="radiogroup" aria-label="Session energy and quality" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {[1, 2, 3, 4, 5].map(val => (
                            <button
                                key={val}
                                type="button"
                                role="radio"
                                aria-checked={rating === val}
                                aria-label={`${val} of 5`}
                                onClick={() => setRating(val)}
                                style={{
                                    background: rating === val ? 'color-mix(in srgb, var(--accent) 20%, transparent)' : 'color-mix(in srgb, var(--ink) 5%, transparent)',
                                    border: `1px solid ${rating === val ? 'var(--accent)' : 'var(--panel-border)'}`,
                                    color: rating === val ? 'var(--accent)' : 'var(--text-secondary)',
                                    borderRadius: '8px',
                                    padding: '0 12px',
                                    minHeight: '44px',
                                    minWidth: '44px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px',
                                    fontWeight: 'bold',
                                    fontSize: '13px'
                                }}
                            >
                                <Star size={14} fill={rating >= val ? 'var(--accent)' : 'none'} color={rating >= val ? 'var(--accent)' : 'currentColor'} />
                                <span>{val}</span>
                            </button>
                        ))}
                        <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{rating} of 5</span>
                    </div>
                </div>

                {/* Journal Note */}
                <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                        Reflection & Notes
                    </label>
                    <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="How was the session? (e.g. hit 20 clean reps, felt energized, focused deeply)"
                        rows={3}
                        style={{
                            width: '100%',
                            boxSizing: 'border-box',
                            background: 'color-mix(in srgb, var(--ink) 10%, transparent)',
                            border: '1px solid var(--panel-border)',
                            borderRadius: '8px',
                            color: 'var(--text-primary)',
                            padding: '10px 12px',
                            fontSize: '13px',
                            fontFamily: 'inherit',
                            resize: 'vertical'
                        }}
                    />
                </div>

                {/* Media Proof URL */}
                <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                        Video or Photo Link (Optional Proof)
                    </label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input
                            type="url"
                            value={mediaUrl}
                            onChange={handleUrlChange}
                            placeholder="Paste YouTube, Loom, TikTok, Instagram, or photo link..."
                            style={{
                                flex: 1,
                                background: 'color-mix(in srgb, var(--ink) 10%, transparent)',
                                border: '1px solid var(--panel-border)',
                                borderRadius: '8px',
                                color: 'var(--text-primary)',
                                padding: '10px 12px',
                                fontSize: '13px'
                            }}
                        />
                        {mediaUrl && (
                            <a
                                href={mediaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open link in new tab"
                                style={{
                                    padding: '10px',
                                    borderRadius: '8px',
                                    background: 'color-mix(in srgb, var(--ink) 8%, transparent)',
                                    color: 'var(--text-primary)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                            >
                                <ExternalLink size={16} />
                            </a>
                        )}
                    </div>

                    {/* Media Type Badges */}
                    {mediaUrl.trim() && (
                        <div style={{ display: 'flex', gap: '8px', marginTop: '8px', alignItems: 'center' }}>
                            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Type:</span>
                            {(['video', 'image', 'social', 'link'] as MediaType[]).map(t => (
                                <button
                                    key={t}
                                    type="button"
                                    onClick={() => setMediaType(t)}
                                    style={{
                                        background: mediaType === t ? 'rgba(56, 189, 248, 0.2)' : 'color-mix(in srgb, var(--ink) 4%, transparent)',
                                        border: `1px solid ${mediaType === t ? '#38bdf8' : 'var(--panel-border)'}`,
                                        color: mediaType === t ? '#38bdf8' : 'var(--text-secondary)',
                                        padding: '3px 8px',
                                        borderRadius: '6px',
                                        fontSize: '11px',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        textTransform: 'capitalize'
                                    }}
                                >
                                    {t === 'video' && <Video size={12} />}
                                    {t === 'image' && <Camera size={12} />}
                                    {t === 'social' && <Share2 size={12} />}
                                    {t === 'link' && <Link2 size={12} />}
                                    <span>{t}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

            </div>
                {/* Action Buttons */}
                <div className="modal-form-actions" style={{ justifyContent: 'space-between' }}>
                    {experience ? (
                        <button
                            type="button"
                            onClick={handleDelete}
                            style={{
                                background: 'transparent',
                                border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)',
                                color: 'var(--danger)',
                                padding: '8px 12px',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontSize: '13px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}
                        >
                            <Trash2 size={14} />
                            <span>Remove Log</span>
                        </button>
                    ) : <div />}

                    <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                background: 'color-mix(in srgb, var(--ink) 5%, transparent)',
                                border: '1px solid var(--panel-border)',
                                color: 'var(--text-secondary)',
                                padding: '8px 16px',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontSize: '13px'
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            className="primary"
                            style={{
                                padding: '8px 20px',
                                borderRadius: '6px',
                                fontWeight: 'bold',
                                fontSize: '13px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}
                        >
                            <Check size={16} />
                            <span>Save Experience</span>
                        </button>
                    </div>
                </div>
            </div>
        </BaseModal>
    );
}
