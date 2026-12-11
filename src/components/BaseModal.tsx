import {getAppRoot, getContainerWidth} from '../hooks/useContainerWidth';
import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const SIZE_EASE = `height 0.3s ${EASE}, min-height 0.3s ${EASE}, max-height 0.3s ${EASE}, border-radius 0.3s ease`;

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
    // Sheet sizes (phones/tablets): opens at 85%; scrolling the content or dragging the handle up grows it to full
    // height, pulling down at the top shrinks it back, and pulling down again closes it (his ask 2026-12-11).
    const [expanded, setExpanded] = useState(false);
    const dragFromRef = useRef<'handle' | 'body' | null>(null);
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
            setExpanded(false);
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

    const PULL = 70; // px down that shrinks a full sheet; 120 closes a normal one

    const startDrag = (y: number, from: 'handle' | 'body') => {
        touchStartRef.current = y;
        dragFromRef.current = from;
        // the sheet follows the finger (no transform easing) but still grows smoothly if a scroll expands it
        if (contentRef.current) contentRef.current.style.transition = SIZE_EASE;
    };

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        if (isDrawerActive() && e.touches[0]) startDrag(e.touches[0].clientY, 'handle');
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
        if (touchStartRef.current === null || !e.touches[0]) return;
        const deltaY = e.touches[0].clientY - touchStartRef.current;
        if (deltaY < -30 && !expanded) { // the handle pulled up: full height
            setExpanded(true);
            touchStartRef.current = e.touches[0].clientY;
            return;
        }
        setDragY(deltaY > 0 ? deltaY : 0);
    };

    const handleTouchEnd = () => {
        if (touchStartRef.current === null) return;
        touchStartRef.current = null;
        dragFromRef.current = null;
        if (contentRef.current) {
            contentRef.current.style.transition = `transform 0.3s ${EASE}, ${SIZE_EASE}`;
        }
        if (expanded && dragY > PULL) {
            setExpanded(false); // one step down: back to the normal size
            setDragY(0);
        } else if (!expanded && dragY > 120 && onClose) {
            onClose();
            setTimeout(() => setDragY(0), 300);
        } else {
            setDragY(0);
        }
    };

    // The content: scrolling it grows the sheet; pulling down while it is at its top works like the handle.
    const onBodyScroll = (e: React.UIEvent<HTMLDivElement>) => {
        if (!expanded && isDrawerActive() && e.currentTarget.scrollTop > 8) setExpanded(true);
    };
    const onBodyTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        if (isDrawerActive() && e.touches[0] && e.currentTarget.scrollTop <= 0) startDrag(e.touches[0].clientY, 'body');
    };
    const onBodyTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
        if (dragFromRef.current !== 'body' || touchStartRef.current === null || !e.touches[0]) return;
        const deltaY = e.touches[0].clientY - touchStartRef.current;
        if (deltaY <= 0 || e.currentTarget.scrollTop > 0) { // scrolling the content, not pulling the sheet
            touchStartRef.current = null;
            dragFromRef.current = null;
            setDragY(0);
            return;
        }
        setDragY(deltaY);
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
            className={`modal-content drawer-mode-${drawerMode} ${isKeyboardOpen && isDrawerActive() ? 'keyboard-active-mobile' : ''} ${expanded && isDrawerActive() ? 'drawer-expanded' : ''}`}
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
            <div className={`modal-body ${bodyClassName || ''}`}
                 onScroll={onBodyScroll}
                 onTouchStart={onBodyTouchStart}
                 onTouchMove={onBodyTouchMove}
                 onTouchEnd={handleTouchEnd}
                 onTouchCancel={handleTouchEnd}>
                {children}
            </div>
        </div>
    </div>, getAppRoot() ?? document.body);
}
