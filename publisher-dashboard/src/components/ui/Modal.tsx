'use client';

import { useEffect, useId, useRef, useState, ReactNode } from 'react';
import ConfirmDialog from './ConfirmDialog';

interface ModalProps {
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Max width class, defaults to max-w-2xl */
  maxWidth?: string;
  /** Hide the built-in header close button */
  hideClose?: boolean;
  /** When true, closing via Escape/backdrop/✕ asks for confirmation first */
  isDirty?: boolean;
  /** Custom confirm message when isDirty is set */
  dirtyMessage?: string;
  /** Sticky footer rendered below the scrollable content — use for primary actions */
  footer?: ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({ onClose, title, children, maxWidth = 'max-w-2xl', hideClose, isDirty, dirtyMessage, footer }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const openerRef = useRef<Element | null>(null);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;

  const [confirmingClose, setConfirmingClose] = useState(false);

  const requestClose = () => {
    if (dirtyRef.current) {
      setConfirmingClose(true);
      return;
    }
    onClose();
  };

  // Move focus into the dialog on open, return it to the opener on close.
  useEffect(() => {
    openerRef.current = document.activeElement;
    const dialog = dialogRef.current;
    const focusables = dialog?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    (focusables && focusables.length > 0 ? focusables[0] : dialog)?.focus();
    return () => {
      const opener = openerRef.current;
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') requestClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const onDialogKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const els = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (els.length === 0) { e.preventDefault(); return; }
    const first = els[0];
    const last = els[els.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
      onClick={requestClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
        className={`bg-white rounded-xl shadow-2xl w-full ${maxWidth} max-h-[90vh] flex flex-col outline-none`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          {!hideClose && (
            <button
              onClick={requestClose}
              className="text-gray-400 hover:text-gray-600 text-2xl leading-none w-11 h-11 -mr-2 flex items-center justify-center rounded-lg hover:bg-gray-100"
              aria-label="Close dialog"
            >✕</button>
          )}
        </div>
        <div className="overflow-y-auto flex-1 p-5">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t bg-gray-50 px-5 py-4 rounded-b-xl">
            {footer}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmingClose}
        title="Discard unsaved changes?"
        message={dirtyMessage ?? 'You have unsaved changes. Discard them?'}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => { setConfirmingClose(false); onClose(); }}
        onCancel={() => setConfirmingClose(false)}
      />
    </div>
  );
}
