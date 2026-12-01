import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
  title: string;
  /** The close button's accessible name, e.g. "Close settings". */
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * AV-007. A modal dialog: focus moves in on open and back to the opener on
 * close, Tab is trapped inside, Escape and a backdrop click close it.
 *
 * Hand-rolled rather than using `<dialog>`, so the focus and keyboard behaviour
 * is explicit and testable in jsdom.
 */
export function Modal({ title, closeLabel, onClose, children }: ModalProps) {
  const titleId = useId();
  /** Where the press that may become a backdrop click started. */
  const pressOriginRef = useRef<EventTarget | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Move focus in on open and hand it back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const first = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? dialogRef.current)?.focus();

    return () => opener?.focus?.();
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;

      // Focus trap: cycle within the dialog rather than escaping to the page.
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
      );
      if (focusable.length === 0) return;

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  return (
    <div
      className="modal"
      // Dismiss only when a press both starts and ends on the backdrop. Closing
      // on mousedown alone would swallow a drag that began inside the dialog —
      // selecting help text and releasing outside it, say.
      onMouseDown={(event) => {
        pressOriginRef.current = event.target;
      }}
      onClick={(event) => {
        const startedOnBackdrop = pressOriginRef.current === event.currentTarget;
        pressOriginRef.current = null;
        if (startedOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <header className="modal__header">
          <h2 className="modal__title" id={titleId}>
            {title}
          </h2>
          <button type="button" className="modal__close" onClick={onClose} aria-label={closeLabel}>
            &times;
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
