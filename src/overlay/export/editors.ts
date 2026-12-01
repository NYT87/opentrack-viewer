/**
 * AV-1034 (TD-106). Which export each video editor is pointed to, and why in a sentence. The record
 * is TD-106's table; the entries are written from each vendor's documentation as far as it could be
 * read, and none has been imported in the editor yet (`checked: false`).
 */
export type EditorFormat = 'png' | 'mov' | 'webm';

export type EditorId = 'any' | 'premiere' | 'aftereffects' | 'finalcut' | 'resolve';

export interface EditorChoice {
  id: EditorId;
  label: string;
  /** Null for "any editor": picking it changes nothing. */
  format: EditorFormat | null;
  why: string;
  /** Whether someone has imported the test files in the editor. Always false until they do. */
  checked: boolean;
  /** Whether the reason was written from the vendor's page; false where the page could not be read. */
  fromDocs: boolean;
}

export const EDITORS: readonly EditorChoice[] = [
  { id: 'any', label: 'Any editor', format: null, why: 'Pick the format yourself; the PNG sequence is read by every editor.', checked: false, fromDocs: false },
  {
    id: 'premiere',
    label: 'Premiere Pro',
    format: 'png',
    why: 'The PNG sequence is the format every editor reads; the MOV is not recommended until it has been imported here.',
    checked: false,
    fromDocs: false,
  },
  {
    id: 'aftereffects',
    label: 'After Effects',
    format: 'png',
    why: 'The PNG sequence is the format every editor reads; the MOV is not recommended until it has been imported here.',
    checked: false,
    fromDocs: false,
  },
  {
    id: 'finalcut',
    label: 'Final Cut Pro',
    format: 'mov',
    why: 'Apple lists QuickTime movies and the Animation codec but the pages read do not describe image sequences as a clip; the MOV keeps alpha in one file.',
    checked: false,
    fromDocs: true,
  },
  {
    id: 'resolve',
    label: 'DaVinci Resolve',
    format: 'png',
    why: 'Resolve 20 lists PNG as a still format and PNG inside a QuickTime movie, and does not list WebM; it does not say whether a movie’s alpha is kept, so the PNG sequence is the safe pick.',
    checked: false,
    fromDocs: true,
  },
];

/** The format recorded for an editor; null where the editor leaves the choice to the reader. */
export function formatForEditor(id: EditorId): EditorFormat | null {
  return EDITORS.find((editor) => editor.id === id)?.format ?? null;
}
