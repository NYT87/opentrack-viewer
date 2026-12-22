import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOutletContext } from 'react-router-dom';
import type { ShellContext } from '../app/AppShell';
import { LOG_TEXT_EXTENSIONS, SUPPORTED_FORMATS } from '../parsers/detectFormat';

export interface FileDropZoneProps {
  onFile?: (file: File) => void;
  /** Takes the accepted files of one pick or drop together, in place of `onFile` for each. */
  onFiles?: (files: File[]) => void;
  /** Lowercase extensions accepted by the current build. */
  acceptedExtensions?: string[];
  disabled?: boolean;
  /** For a page with more than one drop zone, so tests can tell them apart. */
  testId?: string;
  /**
   * AV-1109. Take several files at once, from the picker or a drop: each
   * accepted file is handed to `onFile` in turn, and the ones refused are
   * named together.
   */
  multiple?: boolean;
  /** AV-1014. What the page says it wants, in place of the formats' own wording. */
  title?: string;
  subtitle?: string;
  /**
   * AV-1014. Hears why files were refused, or `undefined` when none were, on
   * every pick or drop, in place of showing it here: a page that may remove
   * the zone shows the reason where it stays.
   */
  onRefused?: (message: string | undefined) => void;
  /**
   * TD-088 (AV-1014). How the zone sorts what it is given: by `extension` (the default), refusing what is
   * not in `acceptedExtensions` here, or `none`, handing every file on to the page, which sorts them by
   * their content and refuses with a reason of its own. The picker's `accept` keeps the extensions either way, as a hint.
   */
  classify?: 'extension' | 'none';
  /** Once the page holds a file: an upload button in the app's header, beside Settings, in place of the box. */
  inHeader?: boolean;
}

/**
 * AV-102. Local file intake via picker and drag/drop. The File object is handed
 * straight to the parser — this component never issues a network request and
 * never creates an object URL it does not revoke.
 */
export function FileDropZone({
  onFile,
  onFiles,
  acceptedExtensions = SUPPORTED_FORMATS,
  disabled = false,
  testId = 'file-input',
  multiple = false,
  title,
  subtitle,
  onRefused,
  classify = 'extension',
  inHeader = false,
}: FileDropZoneProps) {
  // None outside the shell: the button is then drawn in place.
  const headerSlot = useOutletContext<ShellContext | null>()?.uploadSlot;
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [rejection, setRejection] = useState<string | undefined>();

  // AV-1302. A zone that takes CSV takes the other names a data log goes by (the file's content decides).
  const names = useMemo(
    () => (acceptedExtensions.includes('csv') ? [...acceptedExtensions, ...LOG_TEXT_EXTENSIONS] : acceptedExtensions),
    [acceptedExtensions],
  );
  const accept = names.map((extension) => `.${extension}`).join(',');

  const handleFiles = useCallback(
    (list: FileList | null | undefined) => {
      const files = Array.from(list ?? []).slice(0, multiple ? undefined : 1);
      if (files.length === 0) return;
      const accepted = (file: File) =>
        classify === 'none' ||
        names.includes(file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase());
      const refused = files.filter((file) => !accepted(file));
      const reason =
        refused.length === 0
          ? undefined
          : `${refused.map((file) => `"${file.name}"`).join(', ')} ${refused.length === 1 ? 'is' : 'are'} not supported. Choose ${describeFormats(acceptedExtensions)}.`;
      if (onRefused) onRefused(reason);
      else setRejection(reason);
      const taken = files.filter(accepted);
      if (taken.length === 0) return;
      if (onFiles) onFiles(taken);
      else taken.forEach((file) => onFile?.(file));
    },
    [acceptedExtensions, names, classify, onFile, onFiles, onRefused, multiple],
  );

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      setIsDragging(false);
      if (disabled) return;
      handleFiles(event.dataTransfer.files);
    },
    [disabled, handleFiles],
  );

  // The box goes when its first file opens: a keyboard reader who was on it is taken to the button that replaces it.
  const buttonRef = useRef<HTMLButtonElement>(null);
  const boxFocused = useRef(false);
  useEffect(() => {
    if (inHeader && boxFocused.current && document.activeElement === document.body) buttonRef.current?.focus({ preventScroll: true });
    boxFocused.current = false;
  }, [inHeader]);

  const input = (
    <input
      ref={inputRef}
      id={inputId}
      type="file"
      accept={accept}
      multiple={multiple}
      className="dropzone__input"
      disabled={disabled}
      onChange={(event) => {
        handleFiles(event.target.files);
        // Reset so re-selecting the same file fires change again.
        event.target.value = '';
      }}
      data-testid={testId}
    />
  );
  const refusal = rejection && (
    <p className="dropzone__rejection" role="alert">
      {rejection}
    </p>
  );

  if (inHeader) {
    const button = (
      <>
        <button
          ref={buttonRef}
          type="button"
          className="icon-button"
          aria-label="Add files"
          title="Add files. They are read on your device; nothing is uploaded."
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDrop}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4" />
          </svg>
        </button>
        {input}
      </>
    );
    return (
      <>
        {headerSlot ? createPortal(button, headerSlot) : button}
        {refusal}
      </>
    );
  }

  return (
    <div className="dropzone">
      <div
        className={`dropzone__target${isDragging ? ' is-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        onFocus={() => { boxFocused.current = true; }}
        onBlur={() => { boxFocused.current = false; }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        aria-disabled={disabled}
        aria-describedby={`${inputId}-hint`}
      >
        <span className="dropzone__title">
          {title ?? (
            <>
              Drop{' '}
              {multiple
                ? describeFormats(acceptedExtensions)
                    .replace(/^an? /, '')
                    .replace(/ file$/, ' files')
                : describeFormats(acceptedExtensions)}{' '}
              here
            </>
          )}
        </span>
        {/* "Choose", not "click": it is pressed, tapped or chosen with Enter. */}
        <span className="dropzone__subtitle">
          {subtitle ?? (multiple ? 'or choose them' : 'or choose one')}
        </span>
        {input}
      </div>

      <p id={`${inputId}-hint`} className="dropzone__hint">
        Files are read on your device. Nothing is uploaded.
      </p>

      {refusal}
    </div>
  );
}

/** "a GPX file", "a GPX or FIT file", "a GPX, FIT or TCX file". */
export function describeFormats(extensions: readonly string[]): string {
  const names = extensions.map((extension) => extension.toUpperCase());
  if (names.length === 0) return 'a file';
  const joined =
    names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(', ')} or ${names.at(-1)!}`;
  // Said as it is read aloud: "an MP4", spelled out, but "a GPX" and "a FIT".
  const article = /^(?:[AEIOU]|MP|M4)/.test(joined) ? 'an' : 'a';
  return `${article} ${joined} file`;
}
