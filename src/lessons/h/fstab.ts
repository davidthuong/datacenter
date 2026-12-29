import type { State } from './types';
import { findPartition } from './disks';
import { entryAt, FSTAB, makeDirectory, normalizePath } from './filesystem';

export interface FstabEntry { line: number; source: string; target: string; type: string; options: string[] }

const OPTIONS = new Set(['defaults', 'rw', 'ro', 'auto', 'noauto', 'nofail', 'noatime', 'relatime', 'nodev', 'nosuid', 'noexec', 'discard', '_netdev']);
const TYPES = new Set(['xfs', 'ext4', 'vfat', 'auto']);

export function parseFstab(text: string): { entries: FstabEntry[]; badLines: number[] } {
  const entries: FstabEntry[] = [];
  const badLines: number[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim() || raw.trim().startsWith('#')) return;
    const fields = raw.trim().split(/\s+/);
    if (fields.length < 4 || fields.length > 6) badLines.push(index + 1);
    else entries.push({ line: index + 1, source: fields[0], target: fields[1].startsWith('/') ? normalizePath(fields[1]) : fields[1], type: fields[2], options: fields[3].split(',') });
  });
  return { entries, badLines };
}

export const fstabText = (state: State): string => state.system!.files[FSTAB] ?? '';

/** The error `mount` prints for this entry, leaving its mount point aside. */
export function entryProblem(state: State, { source, target, type, options }: FstabEntry): string | null {
  const found = findPartition(state, source);
  if (!found) {
    if (/^\/dev\/sd[ab]$/.test(source)) return `mount: ${target}: wrong fs type, bad option, bad superblock on ${source}, missing codepage or helper program, or other error.`;
    return /^(UUID|LABEL)=/.test(source) ? `mount: ${target}: can't find ${source}.` : `mount: ${target}: special device ${source} does not exist.`;
  }
  if (!TYPES.has(type)) return `mount: ${target}: unknown filesystem type '${type}'.`;
  if (!found.type || (type !== 'auto' && type !== found.type)) return `mount: ${target}: wrong fs type, bad option, bad superblock on /dev/${found.name}, missing codepage or helper program, or other error.`;
  const unknown = options.find((option) => !OPTIONS.has(option) && !/^(umask=|x-systemd\.)/.test(option));
  return unknown === undefined ? null : `mount: ${target}: fsconfig() failed: ${found.type}: Unknown parameter '${unknown}'.`;
}

const isMounted = (state: State, entry: FstabEntry) => {
  const id = findPartition(state, entry.source)?.id;
  return state.system!.mounts.some((mount) => mount.target === entry.target && (mount.source === id || mount.target === '/'));
};

/** Mounts one entry on top of whatever is there. Returns the error, or null. */
export function mountEntry(state: State, entry: FstabEntry): string | null {
  const directory = entry.target.startsWith('/') ? entryAt(state, entry.target) : null;
  if (directory?.kind !== 'directory') return `mount: ${entry.target}: mount point ${directory ? 'is not a directory' : 'does not exist'}.`;
  const problem = entryProblem(state, entry);
  if (problem) return problem;
  const found = findPartition(state, entry.source)!;
  if (isMounted(state, entry)) return `mount: ${entry.target}: /dev/${found.name} already mounted on ${entry.target}.`;
  // `ro` and `rw` override each other; the last one counts.
  state.system!.mounts.push({ source: found.id, target: entry.target, readOnly: entry.options.filter((option) => option === 'ro' || option === 'rw').at(-1) === 'ro' });
  return null;
}

/** `mount -a`: everything that is not mounted yet, in file order. */
export function mountAll(state: State): string[] {
  const { entries, badLines } = parseFstab(fstabText(state));
  const messages = badLines.map((line) => `mount: ${FSTAB}: parse error at line ${line} -- ignored`);
  for (const entry of entries) {
    if (entry.options.includes('noauto') || entry.type === 'swap' || isMounted(state, entry)) continue;
    if (entry.options.includes('nofail') && !findPartition(state, entry.source)) continue;
    const problem = mountEntry(state, entry);
    if (problem) messages.push(problem);
  }
  return messages;
}

/** Mounts at boot. False means emergency mode: a line without `nofail` could not be mounted. */
export function mountAtBoot(state: State): boolean {
  const system = state.system!;
  system.mounts = [{ source: 'root', target: '/', readOnly: false }];
  system.fstabEdited = false;
  // systemd mounts parents before children, whatever the order of the lines, and creates missing directories.
  const depth = (path: string) => path.split('/').filter(Boolean).length;
  const entries = parseFstab(fstabText(state)).entries.filter((entry) => !entry.options.includes('noauto') && entry.type !== 'swap')
    .sort((first, second) => depth(first.target) - depth(second.target));
  let healthy = true;
  for (const entry of entries) {
    const problem = entryProblem(state, entry);
    if (!problem && isMounted(state, entry)) continue;
    if (!problem && entry.target.startsWith('/')) makeDirectory(state, entry.target, true);
    if (problem ?? mountEntry(state, entry)) healthy &&= entry.options.includes('nofail');
  }
  return healthy;
}
