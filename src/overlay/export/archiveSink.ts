import { OverlayExportError } from './errors';
import { ARCHIVE_NAME_PREFIX, type ArchiveStorage } from './protocol';
import { ZIP_MAX_BYTES, type ZipSink } from './zip';
import { archiveLockName } from './archiveOwnership';

/**
 * AV-1006 (TD-039). Where the archive goes while it is being written.
 *
 * A ten-minute export is gigabytes, so it is written to a file in the
 * origin-private file system as it is drawn, through a synchronous access
 * handle — the one write path every engine offers a worker. Where that is
 * missing the chunks are kept in memory, up to a limit, and the export is
 * refused beyond it rather than taking the tab down with it.
 *
 * Nothing here leaves the device: the origin-private file system is private
 * to this origin and this browser profile.
 */

/** What a tab can hold without being killed, with room to spare. */
export const MEMORY_SINK_LIMIT_BYTES = 1_000_000_000;

/**
 * The most an export may be, given where the worker can really put it: a file
 * is limited by the ZIP format, memory by what a tab can hold. The page plans
 * against this before any frame is drawn, so a job that cannot be stored is
 * refused up front instead of failing after minutes of drawing.
 */
export function storageLimitBytes(storage: ArchiveStorage, container: 'zip' | 'mov' = 'zip'): number {
  // AV-1034. A movie's offsets are 64-bit: a file is limited by the disk, which says so on a short write.
  if (storage === 'opfs') return container === 'mov' ? Number.MAX_SAFE_INTEGER : ZIP_MAX_BYTES;
  return MEMORY_SINK_LIMIT_BYTES;
}

export interface ArchiveSink {
  sink: ZipSink;
  /**
   * Writes at an absolute position, for formats that go back to patch a header
   * (an MP4's `mdat` size). Only a file can do this; memory cannot, which is why
   * a burned-in render needs file storage and an image sequence does not.
   */
  writeAt?: (chunk: Uint8Array, position: number) => void;
  /**
   * AV-1034. Overwrites bytes already written, on either storage (memory patches the chunks it
   * holds): a MOV's `mdat` size needs no file, so a movie can be made where the sequence can.
   */
  patchAt: (chunk: Uint8Array, position: number) => void;
  storage: ArchiveStorage;
  /** Closes the archive and hands back the finished file. */
  finish(): Promise<Blob>;
  /** Discards everything written. Safe to call after `finish` fails. */
  abort(): Promise<void>;
}

interface SyncHandle {
  write(buffer: Uint8Array, options?: { at?: number }): number;
  flush(): void;
  close(): void;
}

export function opfsAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function' &&
    typeof (globalThis as { FileSystemFileHandle?: { prototype: object } }).FileSystemFileHandle
      ?.prototype === 'object' &&
    'createSyncAccessHandle' in
      (globalThis as unknown as { FileSystemFileHandle: { prototype: object } })
        .FileSystemFileHandle.prototype
  );
}

async function createOpfsSink(archiveName: string): Promise<ArchiveSink> {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(archiveName, { create: true });
  let access: SyncHandle;
  try {
    access = (await (
      handle as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }
    ).createSyncAccessHandle()) as SyncHandle;
  } catch (error) {
    // The file now exists but will never be written: it must not outlive the
    // attempt, because the caller is about to fall back to memory and forget it.
    await root.removeEntry(archiveName).catch(() => undefined);
    throw error;
  }
  let position = 0;
  let open = true;

  const close = () => {
    if (!open) return;
    open = false;
    try {
      access.flush();
    } finally {
      access.close();
    }
  };

  const writeAt = (chunk: Uint8Array, at: number): number => {
    let written = -1;
    try {
      written = access.write(chunk, { at });
    } catch (error) {
      // Chromium throws, rather than counting short, when the origin's quota runs out.
      if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error;
    }
    // A short write is a full disk or an exhausted quota: say so, do not truncate.
    if (written !== chunk.length) {
      throw new OverlayExportError(
        'storage_failed',
        'This browser could not store the export — there may not be enough free space.',
      );
    }
    return written;
  };

  return {
    storage: 'opfs',
    writeAt: (chunk, at) => void writeAt(chunk, at),
    patchAt: (chunk, at) => void writeAt(chunk, at),
    sink: {
      write(chunk) {
        position += writeAt(chunk, position);
      },
    },
    async finish() {
      close();
      return handle.getFile();
    },
    async abort() {
      try {
        close();
      } catch {
        // already closed, or never opened for writing
      }
      await root.removeEntry(archiveName).catch(() => undefined);
    },
  };
}

function createMemorySink(): ArchiveSink {
  const parts: Uint8Array[] = [];
  let bytes = 0;
  return {
    storage: 'memory',
    patchAt(chunk, position) {
      let start = 0;
      for (const part of parts) {
        const from = Math.max(position, start);
        const to = Math.min(position + chunk.length, start + part.length);
        if (from < to) part.set(chunk.subarray(from - position, to - position), from - start);
        start += part.length;
      }
    },
    sink: {
      write(chunk) {
        bytes += chunk.length;
        if (bytes > MEMORY_SINK_LIMIT_BYTES) {
          throw new OverlayExportError(
            'storage_failed',
            'This browser cannot write an export this large to disk. Choose a lower frame rate or a smaller size.',
          );
        }
        // Copied: the caller reuses its buffers.
        parts.push(chunk.slice());
      },
    },
    async finish() {
      return new Blob(parts as BlobPart[], { type: 'application/zip' });
    },
    async abort() {
      parts.length = 0;
    },
  };
}

export async function createArchiveSink(archiveName: string): Promise<ArchiveSink> {
  if (opfsAvailable() && navigator.locks) {
    try {
      return await createOpfsSink(archiveName);
    } catch {
      // Private browsing and some policies refuse the file system: fall through.
    }
  }
  return createMemorySink();
}

/**
 * Which storage a real export would get *in the worker*: tries to open exactly
 * what the export opens — a file and its synchronous access handle — and
 * removes it again. Only the worker can say, because only the worker is given
 * the access handle, and a browser can have the file system and still refuse it.
 */
export async function probeArchiveStorage(archiveName: string): Promise<ArchiveStorage> {
  const archive = await createArchiveSink(archiveName);
  await archive.abort();
  return archive.storage;
}

/** Removes leftovers from an export that was interrupted by a crash or a closed tab. */
export async function removeStaleArchives(except?: string): Promise<number> {
  // Without cross-tab coordination we cannot distinguish an abandoned file
  // from a download in another page. Preserve it rather than guess.
  if (typeof navigator === 'undefined' || !navigator.locks ||
      typeof navigator.storage?.getDirectory !== 'function') {
    return 0;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (name.startsWith(ARCHIVE_NAME_PREFIX) && name !== except) names.push(name);
    }
    let removed = 0;
    await Promise.all(names.map((name) => navigator.locks.request(
      archiveLockName(name), { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        try {
          await root.removeEntry(name);
          removed += 1;
        } catch {
          // A legacy writer may still hold the file's access handle.
        }
      },
    )));
    return removed;
  } catch {
    // Housekeeping only.
    return 0;
  }
}

export async function removeArchive(archiveName: string): Promise<void> {
  if (typeof navigator === 'undefined' || typeof navigator.storage?.getDirectory !== 'function') {
    return;
  }
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(archiveName);
  } catch {
    // Already gone, or never written to the file system.
  }
}
