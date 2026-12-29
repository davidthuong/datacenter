import type { InstalledSystem, Mount, PartitionId, Repository, State } from './types';
import { addIncident } from './incidents';
import { backupRecord, snapshotsOf } from './scenario';

export const FSTAB = '/etc/fstab';
export const HOME = '/home/admin';
export const SERVICE_CONFIG = backupRecord.config;

/** What the two small boot partitions hold. Nothing in this lesson needs to change them. */
const BOOT_FILES: Record<string, string | null> = { '/': null, '/efi': null, '/grub2': null, '/initramfs.img': '', '/vmlinuz': '' };
const EFI_FILES: Record<string, string | null> = { '/': null, '/EFI': null };

/** System directories the lesson does not let anyone remove, and files other tools own. */
const PROTECTED = new Set(['/', '/boot', '/etc', '/home', HOME, '/tmp', '/var', '/var/lib']);
const MANAGED = new Set(['/etc/hostname', '/etc/resolv.conf', '/etc/os-release']);

export interface Entry { kind: 'file' | 'directory'; content: string }
/** Where a path really lives: the topmost mount above it and the path inside that partition. */
export interface Location { mount: Mount; partition: PartitionId; path: string }

export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}

export function resolvePath(state: State, value: string): string {
  if (value === '~' || value.startsWith('~/')) return normalizePath(HOME + value.slice(1));
  if (value.startsWith('/')) return normalizePath(value);
  return normalizePath(`${state.session.kind === 'server' ? state.session.cwd : HOME}/${value}`);
}

export const isUnder = (path: string, parent: string): boolean => parent === '/' || path === parent || path.startsWith(`${parent}/`);
export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
export const join = (directory: string, name: string): string => normalizePath(`${directory}/${name}`);

export function locate(state: State, path: string): Location {
  const mount = state.system!.mounts.filter((item) => isUnder(path, item.target)).at(-1)!;
  return { mount, partition: mount.source, path: normalizePath(mount.target === '/' ? path : path.slice(mount.target.length)) };
}

function filesOn(state: State, partition: PartitionId): Record<string, string | null> {
  if (partition === 'boot') return BOOT_FILES;
  if (partition === 'efi') return EFI_FILES;
  return partition === 'data' ? state.data.files : state.system!.files;
}

export function repositoriesOn(state: State, partition: PartitionId): Record<string, Repository> {
  if (partition === 'data') return state.data.repositories;
  return partition === 'root' ? state.system!.repositories : {};
}

/** The repository that contains this place, with the path inside it (`/` is the repository itself). */
function repositoryAt(state: State, { partition, path }: Location): { key: string; repository: Repository; inner: string } | null {
  const repositories = repositoriesOn(state, partition);
  const key = Object.keys(repositories).find((item) => isUnder(path, item));
  return key === undefined ? null : { key, repository: repositories[key], inner: normalizePath(path.slice(key.length)) };
}

function namesInRepository(repository: Repository, inner: string): string[] | null {
  switch (inner) {
    case '/': return ['config', 'data', 'index', 'snapshots'];
    case '/data': return ['000.pack', '001.pack', '002.pack'];
    case '/index': return ['index.0'];
    case '/snapshots': return snapshotsOf(repository).map((snapshot) => snapshot.time.replace(' ', 'T'));
    default: return null;
  }
}

export function entryAt(state: State, path: string): Entry | null {
  const place = locate(state, path);
  const value = filesOn(state, place.partition)[place.path];
  if (value !== undefined) return { kind: value === null ? 'directory' : 'file', content: value ?? '' };
  const inside = repositoryAt(state, place);
  if (!inside) return null;
  if (namesInRepository(inside.repository, inside.inner)) return { kind: 'directory', content: '' };
  return namesInRepository(inside.repository, parentOf(inside.inner))?.includes(nameOf(inside.inner)) ? { kind: 'file', content: '\0' } : null;
}

export function namesIn(state: State, directory: string): string[] {
  const place = locate(state, directory);
  const inside = repositoryAt(state, place);
  const names = inside ? namesInRepository(inside.repository, inside.inner) ?? []
    : Object.keys(filesOn(state, place.partition)).filter((path) => path !== '/' && parentOf(path) === place.path).map(nameOf);
  return [...names].sort();
}

/** Expands `*` in every part of a path, like a shell does; no match leaves the text alone. */
export function expandGlob(state: State, value: string): string[] {
  if (!value.includes('*')) return [value];
  let found = [''];
  value.split('/').forEach((part, index) => {
    const pattern = new RegExp(`^${part.split('*').map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    found = found.flatMap((parent) => {
      const prefix = index === 0 ? '' : `${parent}/`;
      if (!part.includes('*')) return [prefix + part];
      const directory = resolvePath(state, prefix || '.');
      return entryAt(state, directory)?.kind === 'directory' ? namesIn(state, directory).filter((name) => pattern.test(name)).map((name) => prefix + name) : [];
    });
  });
  found = found.filter((path) => {
    const entry = entryAt(state, resolvePath(state, path));
    return entry && (!path.endsWith('/') || entry.kind === 'directory');
  });
  return found.length ? found : [value];
}

export function configurationChanged(system: InstalledSystem): void {
  system.configChangedSinceBoot = true;
  system.checkedSinceBoot = false;
}

function put(state: State, place: Location, value: string | null | undefined): void {
  const files = filesOn(state, place.partition);
  const before = files[place.path];
  if (value === undefined) delete files[place.path];
  else files[place.path] = value;
  if (place.partition !== 'root' || before === value) return;
  if (place.path === FSTAB) state.system!.fstabEdited = true;
  if (place.path === FSTAB || place.path === SERVICE_CONFIG) configurationChanged(state.system!);
}

/** Why nothing can be written at this place, or null. */
function blocked(state: State, place: Location): string | null {
  if (place.partition === 'boot' || place.partition === 'efi') return 'bài này không mô phỏng việc sửa phân vùng khởi động';
  if (place.mount.readOnly) return 'Read-only file system';
  if (place.partition === 'root' && MANAGED.has(place.path)) return 'bài này không sửa thẳng file này. Mạng sửa ở Console từ xa, tên máy đổi bằng hostnamectl';
  const inside = repositoryAt(state, place);
  return inside && inside.inner !== '/' ? 'file trong kho do nebula-backup quản lý, bài này không mô phỏng việc ghi vào đó' : null;
}

export function writeProblem(state: State, path: string): string | null {
  if (entryAt(state, path)?.kind === 'directory') return 'Is a directory';
  if (entryAt(state, parentOf(path))?.kind !== 'directory') return 'No such file or directory';
  return blocked(state, locate(state, path));
}

export function writeText(state: State, path: string, content: string): string | null {
  const problem = writeProblem(state, path);
  if (!problem) put(state, locate(state, path), content);
  return problem;
}

export function makeDirectory(state: State, path: string, withParents: boolean): string | null {
  const entry = entryAt(state, path);
  if (entry) return withParents && entry.kind === 'directory' ? null : 'File exists';
  const parent = entryAt(state, parentOf(path));
  if (parent?.kind === 'file') return 'Not a directory';
  if (!parent) {
    const problem = withParents ? makeDirectory(state, parentOf(path), true) : 'No such file or directory';
    if (problem) return problem;
  }
  const problem = blocked(state, locate(state, path));
  if (!problem) put(state, locate(state, path), null);
  return problem;
}

function loseRepository(state: State, partition: PartitionId, key: string, how: string): void {
  const repositories = repositoriesOn(state, partition);
  if (partition === 'data' && repositories[key].oldSnapshots > 0) addIncident(state, 'data-destroyed', 'data', `Kho backup trên DATA bị ${how}.`);
  delete repositories[key];
}

function erase(state: State, place: Location): void {
  for (const path of Object.keys(filesOn(state, place.partition))) {
    if (path !== '/' && isUnder(path, place.path)) put(state, { ...place, path }, undefined);
  }
  // Losing any part of a repository makes the whole repository unusable.
  for (const key of Object.keys(repositoriesOn(state, place.partition))) {
    if (isUnder(key, place.path) || isUnder(place.path, key)) loseRepository(state, place.partition, key, 'xoá');
  }
}

/** `rm -r`. Contents of anything mounted below go too; the mount points themselves stay busy. */
export function removeTree(state: State, path: string): { changed: boolean; problem: string | null } {
  const refused = (problem: string) => ({ changed: false, problem });
  const place = locate(state, path);
  const below = state.system!.mounts.filter((mount) => mount.target !== '/' && isUnder(mount.target, path));
  if (place.partition === 'root' && (PROTECTED.has(place.path) || MANAGED.has(place.path))) return refused('bài này không mô phỏng việc xoá file hệ thống');
  if (!below.length) {
    if (place.partition === 'boot' || place.partition === 'efi') return refused('bài này không mô phỏng việc sửa phân vùng khởi động');
    if (place.mount.readOnly) return refused('Read-only file system');
    erase(state, place);
    return { changed: true, problem: null };
  }
  const data = below.find((mount) => mount.source === 'data' && locate(state, mount.target).mount === mount);
  if (data && !data.readOnly) erase(state, { mount: data, partition: 'data', path: '/' });
  return { changed: Boolean(data && !data.readOnly), problem: 'Device or resource busy' };
}

export function moveTree(state: State, from: string, to: string): string | null {
  const source = locate(state, from);
  const target = locate(state, to);
  if (state.system!.mounts.some((mount) => mount.target !== '/' && isUnder(mount.target, from))) return 'Device or resource busy';
  if (source.partition === 'root' && PROTECTED.has(source.path)) return 'bài này không mô phỏng việc chuyển thư mục hệ thống';
  if (isUnder(to, from)) return 'cannot move a directory into itself';
  if (entryAt(state, parentOf(to))?.kind !== 'directory') return 'No such file or directory';
  const inside = repositoryAt(state, source);
  const partOfRepository = inside !== null && inside.inner !== '/';
  const problem = blocked(state, target) ?? (partOfRepository ? (source.mount.readOnly ? 'Read-only file system' : null) : blocked(state, source));
  if (problem) return problem;
  if (partOfRepository) {
    loseRepository(state, source.partition, inside.key, 'chuyển bớt file ra ngoài');
    return null;
  }
  const repositories = repositoriesOn(state, source.partition);
  const moved = Object.keys(repositories).filter((key) => isUnder(key, source.path));
  if (moved.some((key) => repositories[key].oldSnapshots > 0) && target.partition !== 'data') return 'No space left on device';
  const files = filesOn(state, source.partition);
  const rebase = (path: string) => normalizePath(target.path + path.slice(source.path.length));
  for (const path of Object.keys(files).filter((item) => isUnder(item, source.path))) {
    const value = files[path];
    put(state, { ...source, path }, undefined);
    put(state, { ...target, path: rebase(path) }, value);
  }
  for (const key of moved) {
    const repository = repositories[key];
    if (source.partition === 'data' && repository.oldSnapshots > 0) addIncident(state, 'data-destroyed', 'data', 'Kho backup trên DATA bị chuyển khỏi chỗ của nó.');
    delete repositories[key];
    repositoriesOn(state, target.partition)[rebase(key)] = repository;
  }
  return null;
}
