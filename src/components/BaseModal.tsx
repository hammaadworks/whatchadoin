import {getAppRoot, getContainerWidth} from '../hooks/useContainerWidth';
import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';

interface BaseModalProps {
    isOpen?: boolean;
    onClose?: () => void;
    title?: React.ReactNode;
    children?: React.ReactNode;
    maxWidth?: string;
    drawerMode?: 'mobile' | 'tablet' | 'none';
    bodyClassName?: string;
}

export default function BaseModal({
                                      isOpen = true, onClose, title, children, maxWidth = '400px', drawerMode = 'mobile', bodyClassName
                                  }: BaseModalProps) {
    const contentRef = useRef<HTMLDivElement>(null);
    const [dragY, setDragY] = useState(0);
    const touchStartRef = useRef<number | null>(null);
    const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
    const titleId = React.useId();

    const isDrawerActive = () => {
        if (drawerMode === 'none') return false;
        if (drawerMode === 'tablet') return getContainerWidth() < 1180;
        return getContainerWidth() <= 768;
    };

    useEffect(() => {
        // Only run viewport listener on mobile/tablet drawer mode; never on PC desktop
        if (!isOpen || !isDrawerActive()) return;

        const vv = window.visualViewport;
        if (!vv) return;

        const handleViewportChange = () => {
            const heightDiff = window.innerHeight - vv.height;
            setIsKeyboardOpen(heightDiff > 120);
        };

        vv.addEventListener('resize', handleViewportChange);
        vv.addEventListener('scroll', handleViewportChange);

        return () => {
            vv.removeEventListener('resize', handleViewportChange);
            vv.removeEventListener('scroll', handleViewportChange);
            setIsKeyboardOpen(false);
        };
    }, [isOpen]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && onClose) {
                onClose();
            }
        };
        if (isOpen) {
            window.addEventListener('keydown', handleKeyDown);
            document.body.style.overflow = 'hidden';
            document.documentElement.style.overflow = 'hidden';
            // Prevent iOS Safari background scrolling
            document.body.style.position = 'fixed';
            document.body.style.width = '100%';
            document.body.style.top = `-${window.scrollY}px`;
            setDragY(0); // Reset drag on open
        }
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = '';
            document.documentElement.style.overflow = '';
            const scrollY = document.body.style.top;
            document.body.style.position = '';
            document.body.style.width = '';
            document.body.style.top = '';
            if (scrollY) {
                window.scrollTo(0, parseInt(scrollY || '0', 10) * -1);
            }
        };
    }, [isOpen, onClose]);

    // Dialog semantics: move focus in, keep Tab inside, give focus back to whatever opened it.
    useEffect(() => {
        if (!isOpen) return;
        const opener = document.activeElement as HTMLElement | null;
        const root = contentRef.current;
        const focusables = () => Array.from(root?.querySelectorAll<HTMLElement>(
            'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
        ) ?? []).filter((el) => el.offsetParent !== null);
        const first = focusables().find((el) => !el.classList.contains('modal-close-btn')) ?? focusables()[0];
        (first ?? root)?.focus({preventScroll: true});
        const onTab = (e: KeyboardEvent) => {
            if (e.key !== 'Tab' || !root) return;
            const list = focusables();
            if (list.length === 0) { e.preventDefault(); return; }
            const a = list[0]!, z = list[list.length - 1]!;
            if (!root.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
            else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
            else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
        };
        document.addEventListener('keydown', onTab);
        return () => {
            document.removeEventListener('keydown', onTab);
            if (opener && document.contains(opener)) opener.focus({preventScroll: true});
        };
    }, [isOpen]);

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        if (isDrawerActive() && e.touches[0]) {
            touchStartRef.current = e.touches[0].clientY;
            if (contentRef.current) {
                contentRef.current.style.transition = 'none';
            }
        }
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
        if (touchStartRef.current === null || !e.touches[0]) return;
        const currentY = e.touches[0].clientY;
        const deltaY = currentY - touchStartRef.current;

        if (deltaY > 0) {
            setDragY(deltaY);
        } else {
            setDragY(0);
        }
    };

    const handleTouchEnd = () => {
        if (touchStartRef.current === null) return;
        touchStartRef.current = null;

        if (contentRef.current) {
            contentRef.current.style.transition = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
        }

        if (dragY > 120 && onClose) {
            onClose();
            setTimeout(() => setDragY(0), 300);
        } else {
            setDragY(0);
        }
    };

    if (!isOpen) return null;

    return createPortal(<div
        className={`modal-overlay drawer-mode-${drawerMode}`}
        onClick={(e) => {
            if (e.target === e.currentTarget && onClose) onClose();
        }}
        style={{touchAction: 'none'}}
    >
        <div
            ref={contentRef}
            className={`modal-content drawer-mode-${drawerMode} ${isKeyboardOpen && isDrawerActive() ? 'keyboard-active-mobile' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-label={title ? undefined : 'Dialog'}
            tabIndex={-1}
            onClick={e => e.stopPropagation()}
            style={{
                '--modal-max-width': maxWidth, touchAction: 'auto', transform: dragY > 0 ? `translateY(${dragY}px)` : undefined
            } as React.CSSProperties}
        >
            <div
                className="mobile-drag-handle"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                style={{
                    display: isDrawerActive() ? 'flex' : 'none',
                    justifyContent: 'center',
                    paddingTop: '12px',
                    paddingBottom: '12px',
                    cursor: 'grab',
                    touchAction: 'none'
                }}
            >
                <div style={{width: '40px', height: '5px', background: 'var(--panel-border)', borderRadius: '10px'}}/>
            </div>
            {(title || onClose) && (
                <div className="modal-header" style={{paddingTop: isDrawerActive() ? '4px' : '16px'}}>
                    <h2 className="modal-title" id={titleId}>{title}</h2>
                    {onClose && (
                        <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
                            <X size={24}/>
                        </button>)}
                </div>)}
            <div className={`modal-body ${bodyClassName || ''}`}>
                {children}
            </div>
        </div>
    </div>, getAppRoot() ?? document.body);
}
