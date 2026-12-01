import { describe, expect, it } from 'vitest';
import { EDITORS, formatForEditor } from './editors';
import { planExport } from './plan';
import { storageLimitBytes } from './archiveSink';
import { ZIP_MAX_BYTES, ZIP_MAX_ENTRIES } from './zip';

describe('the editor table (AV-1034, TD-106)', () => {
  it('records a format and a reason for each editor, and none as checked', () => {
    expect(EDITORS.map((e) => e.label)).toEqual(['Any editor', 'Premiere Pro', 'After Effects', 'Final Cut Pro', 'DaVinci Resolve']);
    for (const editor of EDITORS) {
      expect(editor.why.length).toBeGreaterThan(10);
      expect(editor.checked).toBe(false);
    }
    expect(formatForEditor('any')).toBeNull();
    expect(formatForEditor('finalcut')).toBe('mov');
    expect(formatForEditor('premiere')).toBe('png');
  });
});

describe('a MOV plan (AV-1034)', () => {
  const input = { videoDurationSeconds: 60, fps: 30, width: 1920, height: 1080 };
  it('is the PNG sequence less the ZIP headers', () => {
    expect(planExport({ ...input, container: 'mov' }).estimatedBytes).toBeLessThan(planExport(input).estimatedBytes);
  });
  it('has no 65,535-file or 4 GB limit on a file', () => {
    const long = { ...input, videoDurationSeconds: 3600, fps: 60 };
    expect(planExport(long).fitsArchive).toBe(false);
    expect(planExport({ ...long, container: 'mov', limitBytes: storageLimitBytes('opfs', 'mov') }).fitsArchive).toBe(true);
    expect(storageLimitBytes('opfs')).toBe(ZIP_MAX_BYTES);
    expect(ZIP_MAX_ENTRIES).toBeLessThan(3600 * 60);
  });
});
