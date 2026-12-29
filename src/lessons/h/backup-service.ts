import type { BackupConfig, Repository, State } from './types';
import { clock } from './clock';
import { partition } from './disks';
import { configurationChanged, entryAt, locate, makeDirectory, namesIn, normalizePath, repositoriesOn, SERVICE_CONFIG } from './filesystem';
import { otherHosts, serverRecords, snapshotsOf } from './scenario';

interface Reply { ok: boolean; output: string }
const ok = (output = ''): Reply => ({ ok: true, output });

const DEFAULT_CONFIG = `# Cấu hình nebula-backup
repo: /var/lib/nebula-backup/repo
schedule: "02:00"
clients: []
`;

const unquote = (value: string) => value.replace(/^(['"])(.*)\1$/, '$2');

/** Reads the small part of YAML this file needs: two values and a list of machines. */
export function parseConfig(text: string): BackupConfig | { error: string } {
  const values: Record<string, string> = {};
  let clients: string[] | null = null;
  let inClients = false;
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/(^|\s)#.*$/, '').trimEnd();
    if (!line.trim()) continue;
    const bad = { error: `dòng ${index + 1} sai cú pháp: ${line.trim()}` };
    const item = line.match(/^\s*-\s+(\S.*)$/);
    if (item) {
      if (!inClients) return bad;
      clients!.push(unquote(item[1]));
      continue;
    }
    const pair = line.match(/^(\w+):(?:\s+(.*))?$/);
    if (!pair) return bad;
    const [, key, value = ''] = pair;
    inClients = false;
    if (key === 'clients') {
      const list = value.match(/^\[(.*)\]$/);
      if (value && !list) return bad;
      clients = (list?.[1] ?? '').split(',').map((name) => unquote(name.trim())).filter(Boolean);
      inClients = !value;
    } else if (key === 'repo' || key === 'schedule') values[key] = unquote(value);
    else return { error: `dòng ${index + 1}: không có mục ${key}` };
  }
  if (!values.repo?.startsWith('/')) return { error: 'thiếu mục repo, hoặc repo không phải đường dẫn đầy đủ' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.schedule ?? '')) return { error: 'thiếu mục schedule, hoặc giờ không ở dạng HH:MM' };
  if (!clients) return { error: 'thiếu mục clients' };
  return { repo: normalizePath(values.repo), schedule: values.schedule, clients };
}

function log(state: State, message: string): void {
  state.system!.journal.push(`Dec ${clock(state).date.slice(-2)} ${clock(state).time}:00 nebula-backup: ${message}`);
}

const volumeOf = (source: string) => (source === 'data' ? 'data' as const : 'os' as const);

/** Opens the repository of the configuration, or makes one in an empty directory. */
function openRepository(state: State, repo: string): { error: string } | { volume: 'data' | 'os'; path: string; repository: Repository } {
  const place = locate(state, repo);
  const repositories = repositoriesOn(state, place.partition);
  const volume = volumeOf(place.partition);
  if (repositories[place.path]) return { volume, path: place.path, repository: repositories[place.path] };
  const entry = entryAt(state, repo);
  if (!entry) return { error: `không có thư mục kho ${repo}` };
  if (entry.kind === 'file' || namesIn(state, repo).length) return { error: `${repo} không phải kho backup và cũng không phải thư mục rỗng` };
  if (place.mount.readOnly || (place.partition !== 'data' && place.partition !== 'root')) return { error: `không ghi được vào ${repo}` };
  repositories[place.path] = { oldSnapshots: 0, newSnapshots: [], checkedAt: null };
  log(state, `kho mới tạo trong ${repo}`);
  return { volume, path: place.path, repository: repositories[place.path] };
}

/** Starts the service with the file as it is now. Returns whether it is running. */
export function startService(state: State): boolean {
  const { service } = state.system!;
  const entry = entryAt(state, SERVICE_CONFIG);
  const config = entry?.kind === 'file' ? parseConfig(entry.content) : { error: `không có file ${SERVICE_CONFIG}` };
  const opened = 'error' in config ? config : openRepository(state, config.repo);
  if ('error' in config || 'error' in opened) {
    const failure = 'error' in config ? `cấu hình: ${config.error}` : (opened as { error: string }).error;
    Object.assign(service, { status: 'failed', loaded: null, failure });
    log(state, `không khởi động được: ${failure}`);
    return false;
  }
  Object.assign(service, { status: 'active', failure: null, loaded: { ...config, volume: opened.volume, repositoryPath: opened.path } });
  log(state, `đang chạy, kho ${config.repo}: ${snapshotsOf(opened.repository).length} bản backup, ${config.clients.length} máy`);
  return true;
}

export function stopService(state: State): void {
  const { service } = state.system!;
  if (service.status === 'active') log(state, 'đã dừng');
  Object.assign(service, { status: 'inactive', loaded: null, failure: null });
}

export function installPackage(state: State): void {
  const system = state.system!;
  makeDirectory(state, '/etc/nebula-backup', true);
  makeDirectory(state, '/var/lib/nebula-backup/repo', true);
  // Like a real package, it leaves a configuration file that is already there alone.
  system.files[SERVICE_CONFIG] ??= DEFAULT_CONFIG;
  system.service.installed = true;
  configurationChanged(system);
}

export function serviceStatus(state: State): string {
  const { service, journal } = state.system!;
  const active = { active: 'active (running)', inactive: 'inactive (dead)', failed: 'failed (Result: exit-code)' }[service.status];
  return [
    `${service.status === 'active' ? '●' : service.status === 'failed' ? '×' : '○'} nebula-backup.service - Nebula Backup`,
    `     Loaded: loaded (/usr/lib/systemd/system/nebula-backup.service; ${service.enabled ? 'enabled' : 'disabled'})`,
    `     Active: ${active}`,
    ...(journal.length ? ['', ...journal.slice(-3)] : []),
  ].join('\n');
}

function runBackup(state: State, repository: Repository): Reply {
  const { loaded } = state.system!.service;
  if (!loaded!.clients.length) return ok('Cấu hình không có máy nào, không có gì để backup.');
  if (loaded!.volume === 'data' && locate(state, loaded!.repo).mount.readOnly) return ok(`Không ghi được vào ${loaded!.repo}: Read-only file system.`);
  const off = serverRecords.filter((record) => record.id !== 'srv-bak01' && !state.otherServersPowered[record.id]).map((record) => record.name.toLowerCase());
  const known = [...otherHosts.map((host) => host.name), ...serverRecords.map((record) => record.name.toLowerCase())].filter((name) => !off.includes(name));
  const clients = [...new Set(loaded!.clients)];
  const reached = clients.filter((name) => known.includes(name));
  const lines = clients.map((name) => `  ${name.padEnd(12)} ${reached.includes(name) ? 'xong' : 'LỖI: không kết nối được'}`);
  if (!reached.length) return ok([...lines, 'Không backup được máy nào.'].join('\n'));
  state.minutes += 25;
  const { date, time } = clock(state);
  repository.newSnapshots.push({ time: `${date} ${time}`, clients: reached.length });
  log(state, `backup xong ${reached.length}/${clients.length} máy`);
  return ok([...lines, `Đã thêm bản ${date} ${time} vào kho ${loaded!.repo}.`].join('\n'));
}

/** The `nebula-backup` command: it asks the running service, never the file on disk. */
export function backupCommand(state: State, args: string[], sudo: boolean): Reply {
  const [verb] = args;
  if (args.length !== 1 || !['status', 'snapshots', 'check', 'run'].includes(verb)) return { ok: false, output: 'Cách dùng: nebula-backup status | snapshots | check | run' };
  if (verb === 'run' && !sudo) return { ok: false, output: 'nebula-backup: cần quyền root để chạy backup.' };
  const system = state.system!;
  const { loaded } = system.service;
  if (!loaded) return ok('nebula-backup: không kết nối được tới dịch vụ. Dịch vụ không chạy.');
  const repository = repositoriesOn(state, loaded.volume === 'data' ? 'data' : 'root')[loaded.repositoryPath];
  if (!repository) return ok(`nebula-backup: kho ${loaded.repo} không còn.`);
  const snapshots = snapshotsOf(repository);
  if (verb === 'run') return runBackup(state, repository);
  if (verb === 'check') {
    state.minutes += 5;
    repository.checkedAt = snapshots.length;
    return ok(`Đã đọc lại ${snapshots.length} bản backup trong ${loaded.repo}: không có lỗi.`);
  }
  system.checkedSinceBoot = true;
  if (verb === 'snapshots') return ok([...snapshots.map((snapshot) => `${snapshot.time}  ${snapshot.clients} máy`), `Tổng cộng ${snapshots.length} bản backup trong ${loaded.repo}`].join('\n'));
  const source = loaded.volume === 'data' ? 'data' as const : 'root' as const;
  const { name } = partition(state, source);
  return ok([
    'Dịch vụ:    đang chạy',
    `Kho:        ${loaded.repo} (nằm trên /dev/${name})`,
    `Bản backup: ${snapshots.length}${snapshots.length ? `, mới nhất ${snapshots.at(-1)!.time}` : ''}`,
    `Lịch chạy:  ${loaded.schedule} hằng đêm`,
    `Máy:        ${loaded.clients.length ? loaded.clients.join(', ') : 'chưa có máy nào'}`,
  ].join('\n'));
}
