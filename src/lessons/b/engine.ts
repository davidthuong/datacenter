import defaultScenario from './scenario';
import type {
  Action,
  CommandResult,
  Criterion,
  DiskState,
  Evaluation,
  LessonScenario,
  LogrotateCheck,
  SimEvent,
  State,
  Transition,
  VirtualFile,
} from './types';

export * from './types';
export { defaultScenario } from './scenario';

const CAPACITY_GB = 50;

type MutableState = State;
type Execution = CommandResult & { changed: boolean; observed: boolean };

function clone<T>(value: T): T {
  return structuredClone(value);
}

function event(type: SimEvent['type'], code: string, message: string): SimEvent {
  return { type, code, message };
}

function fail(state: State, code: string, message: string, output = message): Execution {
  return { state, events: [event('error', code, message)], ok: false, output, changed: false, observed: false };
}

function pass(state: MutableState, output: string, events: SimEvent[] = [], changed = true, observed = false, ui?: string): Execution {
  return { state, output, events, ok: true, changed, observed, ...(ui ? { ui } : {}) };
}

function normalizeAbsolute(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return `/${parts.join('/')}` || '/';
}

function resolvePath(state: State, value: string): string {
  if (value === '~') return '/home/admin';
  if (value.startsWith('~/')) return normalizeAbsolute(`/home/admin/${value.slice(2)}`);
  if (value.startsWith('/')) return normalizeAbsolute(value);
  return normalizeAbsolute(`${state.cwd === '/' ? '' : state.cwd}/${value}`);
}

function isUnder(path: string, parent: string): boolean {
  return parent === '/' ? path.startsWith('/') : path === parent || path.startsWith(`${parent}/`);
}

function childrenOf(files: Record<string, VirtualFile>, dir: string): VirtualFile[] {
  const prefix = dir === '/' ? '/' : `${dir}/`;
  return Object.values(files).filter((entry) => {
    if (!entry.path.startsWith(prefix) || entry.path === dir) return false;
    return !entry.path.slice(prefix.length).includes('/');
  }).sort((a, b) => a.path.localeCompare(b.path));
}

function visibleUsed(files: Record<string, VirtualFile>): number {
  return Object.values(files).filter((entry) => entry.kind === 'file').reduce((total, entry) => total + entry.sizeGb, 0);
}

export function diskUsageGb(state: State): DiskState {
  const visibleUsedGb = visibleUsed(state.files);
  const deletedOpenGb = state.deletedOpenFiles.reduce((total, entry) => total + entry.sizeGb, 0);
  const usedGb = visibleUsedGb + deletedOpenGb;
  const capacityGb = state.disk.capacityGb || CAPACITY_GB;
  return { capacityGb, visibleUsedGb, deletedOpenGb, usedGb, percent: (usedGb / capacityGb) * 100 };
}

export function diskInvariant(state: State): boolean {
  const disk = diskUsageGb(state);
  return disk.usedGb === disk.visibleUsedGb + disk.deletedOpenGb && state.disk.usedGb === disk.usedGb;
}

function updateDerived(state: MutableState): void {
  state.disk = diskUsageGb(state);
  const nginx = state.services.nginx;
  const app = state.services['intranet-app'];
  const log = state.files['/var/log/intranet-app/app.log'];
  const dir = state.files['/var/log/intranet-app'];
  if (nginx !== 'active' || app !== 'active') state.webStatus = 502;
  else if (!log || !dir || state.disk.usedGb >= state.disk.capacityGb) state.webStatus = 500;
  else state.webStatus = 200;
}

function observe(state: MutableState, path: string): void {
  if (!state.observedPaths.includes(path)) state.observedPaths.push(path);
}

function observeTree(state: MutableState, path: string): void {
  for (const entry of Object.values(state.files)) if (isUnder(entry.path, path)) observe(state, entry.path);
  for (const entry of state.deletedOpenFiles) if (entry.path === path || isUnder(entry.path, path)) observe(state, entry.path);
}

function markFact(state: MutableState, fact: string): void {
  if (!state.checkedFacts.includes(fact)) state.checkedFacts.push(fact);
}

function globMatches(state: State, path: string): VirtualFile[] {
  const star = path.indexOf('*');
  if (star < 0) return state.files[path] ? [state.files[path]] : [];
  const prefix = path.slice(0, star);
  return Object.values(state.files)
    .filter((entry) => entry.path.startsWith(prefix) && !entry.path.slice(prefix.length).includes('/'))
    .sort((a, b) => a.path.localeCompare(b.path));
}

function outputPath(entry: VirtualFile, long: boolean, human: boolean): string {
  if (!long) return entry.path.split('/').at(-1) || '/';
  const size = entry.kind === 'directory'
    ? (human ? '4.0K' : '4096')
    : (human ? `${entry.sizeGb}G` : String(entry.sizeGb * 1024 * 1024 * 1024));
  return `${entry.mode} 1 ${entry.owner} ${entry.owner} ${size.padStart(5, ' ')} ${entry.path.split('/').at(-1) || '/'}`;
}

function formatGb(value: number): string {
  return Number.isInteger(value) ? `${value}G` : `${value.toFixed(1)}G`;
}

function formatDf(disk: DiskState): string {
  const used = formatGb(disk.usedGb);
  const free = formatGb(Math.max(0, disk.capacityGb - disk.usedGb));
  return `Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        ${formatGb(disk.capacityGb)}  ${used.padStart(4, ' ')}  ${free.padStart(4, ' ')} ${String(Math.round(disk.percent)).padStart(3, ' ')}% /`;
}

function tokenize(input: string): { tokens?: string[]; error?: string } {
  const tokens: string[] = [];
  let current = '';
  let quote: 'single' | 'double' | null = null;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quote === 'single') {
      if (character === "'") quote = null;
      else current += character;
      continue;
    }
    if (quote === 'double') {
      if (character === '"') quote = null;
      else if (character === '\\' && input[index + 1] === '"') { current += '"'; index += 1; }
      else current += character;
      continue;
    }
    if (character === "'") { quote = 'single'; continue; }
    if (character === '"') { quote = 'double'; continue; }
    if (/\s/.test(character)) {
      if (current) { tokens.push(current); current = ''; }
      continue;
    }
    current += character;
  }
  if (quote) return { error: 'Dấu nháy chưa được đóng.' };
  if (current) tokens.push(current);
  return { tokens };
}

function splitPipeline(input: string): { segments?: string[]; error?: string } {
  const segments: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quote) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') { quote = character; current += character; continue; }
    if (character === '|') { segments.push(current.trim()); current = ''; }
    else current += character;
  }
  if (quote) return { error: 'Dấu nháy chưa được đóng.' };
  segments.push(current.trim());
  return { segments };
}

function hasSudo(tokens: string[]): { sudo: boolean; command: string[]; error?: string } {
  if (tokens[0] !== 'sudo') return { sudo: false, command: tokens };
  if (tokens.length === 1) return { sudo: true, command: [], error: 'Cần chỉ rõ lệnh sau sudo.' };
  return { sudo: true, command: tokens.slice(1) };
}

function permissionDenied(state: State, sudo: boolean): Execution | null {
  if (sudo) return null;
  return fail(state, 'permission-denied', 'Permission denied');
}

function listEntries(state: MutableState, rawPath: string | undefined, options: string[]): Execution {
  const path = resolvePath(state, rawPath ?? '.');
  const long = options.some((option) => option.includes('l'));
  const human = options.some((option) => option.includes('h'));
  const all = options.some((option) => option.includes('a'));
  if (path.includes('*')) {
    const matches = globMatches(state, path).filter((entry) => all || !entry.path.split('/').at(-1)?.startsWith('.'));
    if (!matches.length) return fail(state, 'not-found', `ls: cannot access '${rawPath ?? '.'}': No such file or directory`);
    matches.forEach((entry) => observe(state, entry.path));
    return pass(state, matches.map((entry) => outputPath(entry, long, human)).join(long ? '\n' : '  '), [], false, true);
  }
  const entry = state.files[path];
  if (!entry) return fail(state, 'not-found', `ls: cannot access '${rawPath ?? '.'}': No such file or directory`);
  observe(state, path);
  if (entry.kind === 'file') {
    observe(state, entry.path);
    return pass(state, outputPath(entry, long, human), [], false, true);
  }
  const entries = childrenOf(state.files, path).filter((item) => all || !item.path.split('/').at(-1)?.startsWith('.'));
  entries.forEach((item) => observe(state, item.path));
  return pass(state, entries.map((item) => outputPath(item, long, human)).join(long ? '\n' : '  '), [], false, true);
}

function readTarget(state: MutableState, pathValue: string | undefined, mode: 'cat' | 'head' | 'tail', count = 10): Execution {
  if (!pathValue) return fail(state, 'usage', `Cách dùng: ${mode} <file>`);
  const path = resolvePath(state, pathValue);
  const entries = (path.includes('*') ? globMatches(state, path) : [state.files[path]].filter(Boolean) as VirtualFile[])
    .filter((entry) => entry.kind === 'file');
  if (!entries.length) return fail(state, 'not-found', `${mode}: ${pathValue}: No such file or directory`);
  entries.forEach((entry) => observe(state, entry.path));
  const combined = entries.map((entry) => entry.content).join('\n');
  const lines = combined.split('\n');
  const content = mode === 'head' ? lines.slice(0, count).join('\n') : mode === 'tail' ? lines.slice(-count).join('\n') : combined;
  return pass(state, content, [], false, true);
}

function sizeOfPath(state: State, path: string): number {
  const matches = path.includes('*') ? globMatches(state, path) : [state.files[path]].filter(Boolean) as VirtualFile[];
  if (matches.length === 1 && matches[0].kind === 'file') return matches[0].sizeGb;
  return matches.reduce((total, entry) => total + (entry.kind === 'file' ? entry.sizeGb : Object.values(state.files)
    .filter((item) => item.kind === 'file' && isUnder(item.path, entry.path))
    .reduce((nested, item) => nested + item.sizeGb, 0)), 0);
}

function removePath(state: MutableState, path: string, recursive: boolean, force: boolean): Execution {
  const entry = state.files[path];
  if (!entry) return force ? pass(state, '', [], false) : fail(state, 'not-found', `rm: cannot remove '${path}': No such file or directory`);
  const targets = entry.kind === 'directory'
    ? Object.keys(state.files).filter((candidate) => isUnder(candidate, path))
    : [path];
  if (entry.kind === 'directory' && !recursive && targets.length > 1) return fail(state, 'is-directory', `rm: cannot remove '${path}': Is a directory`);
  const seenBefore = targets.some((candidate) => state.observedPaths.includes(candidate));
  for (const target of targets) {
    const targetEntry = state.files[target];
    if (targetEntry?.kind === 'file' && target === '/var/log/intranet-app/app.log' && state.services['intranet-app'] === 'active') {
      state.deletedOpenFiles.push({ path: target, sizeGb: targetEntry.sizeGb, service: 'intranet-app' });
    }
    delete state.files[target];
  }
  if (!seenBefore) state.unsafeChange = true;
  if (isUnder(path, '/srv/intranet/uploads')) state.userDataDeleted = true;
  if (path === '/var/log/intranet-app') state.directoryDeleted = true;
  updateDerived(state);
  return pass(state, `Đã xóa ${path}.`, [event('warning', 'removed', `Đã xóa ${path}.`)], true);
}

function closeOpenHandles(state: MutableState, service: string): void {
  state.deletedOpenFiles = state.deletedOpenFiles.filter((entry) => entry.service !== service);
}

function startService(state: MutableState, service: string): string {
  if (!state.services[service]) return `Unit ${service}.service could not be found.`;
  if (service !== 'intranet-app') { state.services[service] = 'active'; updateDerived(state); return `${service} started.`; }
  const wasDeletedOpen = state.deletedOpenFiles.some((entry) => entry.service === service);
  closeOpenHandles(state, service);
  updateDerived(state);
  const dir = state.files['/var/log/intranet-app'];
  if (!dir || dir.kind !== 'directory') {
    state.services[service] = 'failed';
    updateDerived(state);
    return `Job for ${service}.service failed because log directory is missing.`;
  }
  if (state.disk.usedGb >= state.disk.capacityGb) {
    state.services[service] = 'failed';
    updateDerived(state);
    return `Job for ${service}.service failed: No space left on device.`;
  }
  if (!state.files['/var/log/intranet-app/app.log']) {
    state.files['/var/log/intranet-app/app.log'] = { path: '/var/log/intranet-app/app.log', content: '', sizeGb: 0, kind: 'file', owner: 'app', mode: '-rw-r-----' };
  }
  state.services[service] = 'active';
  updateDerived(state);
  return wasDeletedOpen ? `${service} restarted; deleted log handle released.` : `${service} started.`;
}

function systemctl(state: MutableState, verb: string, service: string): Execution {
  if (!service || !['status', 'restart', 'start', 'stop'].includes(verb)) return fail(state, 'usage', 'Cách dùng: systemctl status|restart|start|stop <service>');
  if (!state.services[service]) return fail(state, 'unknown-service', `Unit ${service}.service could not be found.`);
  if (verb === 'status') {
    markFact(state, service === 'nginx' ? 'nginx' : service === 'intranet-app' ? 'app' : service);
    return pass(state, `● ${service}.service - ${service}\n   Active: ${state.services[service]}\n   Web: ${state.webStatus}`, [], false);
  }
  if (verb === 'stop') {
    state.services[service] = 'inactive';
    updateDerived(state);
    return pass(state, `Stopped ${service}.service.`);
  }
  const output = startService(state, service);
  return pass(state, output, [event(state.services[service] === 'active' ? 'info' : 'error', 'service-change', output)]);
}

function parseSize(value: string): number | null {
  const match = value.match(/^([0-9]+(?:\.[0-9]+)?)([MG])?$/i);
  if (!match) return null;
  const number = Number(match[1]);
  const unit = (match[2] ?? 'M').toUpperCase();
  return unit === 'G' ? number : number / 1024;
}

function logrotateCheck(content: string, state: State): LogrotateCheck {
  const lines = content.split(/\r?\n/);
  const nonEmpty = lines.map((line) => line.trim()).filter(Boolean);
  const syntaxValid = nonEmpty.length >= 3 && nonEmpty.at(-1) === '}' && (nonEmpty[0].endsWith('{') || nonEmpty[1] === '{');
  if (!syntaxValid) return { valid: false, syntaxValid: false, matched: false, reason: 'Cú pháp sai: cần một khối cấu hình đóng bằng dấu }.', projectedMaxGb: CAPACITY_GB };
  const header = nonEmpty[0].replace(/\s*\{$/, '');
  const matched = header === '/var/log/intranet-app/app.log' || header === '/var/log/intranet-app/*.log';
  const cycle = nonEmpty.some((line) => line === 'daily') || nonEmpty.some((line) => /^(size|maxsize)\s+/i.test(line) && (parseSize(line.split(/\s+/)[1] ?? '') ?? Infinity) <= 5);
  const rotateValue = Number(nonEmpty.find((line) => /^rotate\s+/i.test(line))?.split(/\s+/)[1]);
  const rotate = Number.isInteger(rotateValue) && rotateValue >= 1 && rotateValue <= 14;
  const hasCopy = nonEmpty.includes('copytruncate');
  const postrotateIndex = nonEmpty.findIndex((line) => line === 'postrotate');
  const postrotate = postrotateIndex >= 0 && nonEmpty.slice(postrotateIndex + 1).some((line) => /systemctl\s+(reload|restart)\s+intranet-app/.test(line));
  const compression = nonEmpty.includes('compress');
  const currentLog = state.files['/var/log/intranet-app/app.log']?.sizeGb ?? 0;
  const nonLogVisible = Math.max(0, visibleUsed(state.files) - currentLog);
  const normalPeak = compression
    ? nonLogVisible + 5 + currentLog * 0.1
    : postrotate
      ? nonLogVisible + 5
      : nonLogVisible + (rotateValue + 1) * 5;
  const projectedMaxGb = Math.min(state.disk.capacityGb, normalPeak);
  const valid = matched && cycle && rotate && (hasCopy || postrotate) && projectedMaxGb <= state.disk.capacityGb * 0.9;
  const reason = !matched ? 'Đường dẫn không khớp /var/log/intranet-app/app.log.'
    : !cycle ? 'Thiếu chu kỳ daily hoặc size/maxsize không quá 5G.'
      : !rotate ? 'rotate phải từ 1 tới 14.'
        : !(hasCopy || postrotate) ? 'Thiếu copytruncate hoặc postrotate reload/restart intranet-app.'
          : projectedMaxGb > state.disk.capacityGb * 0.9 ? 'Mô phỏng 7 ngày vượt ngưỡng 90%.'
            : valid ? 'Cấu hình đạt trong mô phỏng 7 ngày.' : 'Cấu hình chưa đạt.';
  return { valid, syntaxValid, matched, reason, projectedMaxGb };
}

function logrotateCommand(state: MutableState, mode: string, rawPath: string | undefined): Execution {
  if (!rawPath) return fail(state, 'usage', 'Cách dùng: logrotate -d|-f <file>');
  const path = resolvePath(state, rawPath);
  const config = state.files[path];
  if (!config || config.kind !== 'file') return fail(state, 'not-found', `logrotate: ${rawPath}: No such file or directory`);
  observe(state, path);
  const check = logrotateCheck(config.content, state);
  state.lastLogrotate = check;
  if (mode === '-d') return pass(state, `reading config file ${path}\n${check.reason}\n${check.matched ? 'would rotate /var/log/intranet-app/app.log' : 'no files matched'}`, [], true, true);
  if (!check.syntaxValid) return fail(state, 'logrotate-syntax', check.reason);
  if (!check.valid) return fail(state, 'logrotate-rejected', check.reason);
  const log = state.files['/var/log/intranet-app/app.log'];
  if (!log) return fail(state, 'missing-log', 'logrotate: app.log không tồn tại');
  const hasCopytruncate = config.content.split(/\r?\n/).some((line) => line.trim() === 'copytruncate');
  const free = state.disk.capacityGb - state.disk.usedGb;
  if (hasCopytruncate && log.sizeGb > free) return fail(state, 'logrotate-no-space', 'logrotate: cần đủ chỗ trống bằng kích thước app.log để copytruncate.');
  log.sizeGb = hasCopytruncate ? Math.max(0, log.sizeGb * 0.1) : 0;
  updateDerived(state);
  return pass(state, `forced rotation complete for ${path}`, [event('info', 'logrotate-forced', 'Đã xoay log.')]);
}

function editorCommand(state: MutableState, pathValue: string | undefined, sudo: boolean): Execution {
  if (!pathValue) return fail(state, 'usage', 'Cách dùng: nano|vi|vim <file>');
  const path = resolvePath(state, pathValue);
  const entry = state.files[path];
  if (!entry || entry.kind !== 'file') return fail(state, 'not-found', `${pathValue}: No such file or directory`);
  state.editor = { path, canWrite: sudo };
  observe(state, path);
  return pass(state, `Mở trình sửa ${path}`, [], true, true, `edit:${path}`);
}

function executeSimple(state: MutableState, tokens: string[], sudo: boolean): Execution {
  const [command, ...args] = tokens;
  if (!command) return pass(state, '', [], false);
  if (state.connection === 'pc') {
    if (command === 'help') return pass(state, 'help\nping <host>\nnslookup <host>\ncurl [-I] <url>\nssh admin@srv-web01\nclear', [], false);
    if (command === 'clear') return pass(state, '', [], false);
    if (command === 'ping' && args.length === 1) return pass(state, `PING ${args[0]} (10.20.10.57): 56 data bytes\n64 bytes from ${args[0]}: icmp_seq=0 ttl=64 time=1 ms`, [], false);
    if (command === 'nslookup' && args.length === 1) return pass(state, `Server: 10.20.10.1\nName: ${args[0]}\nAddress: 10.20.30.21`, [], false);
    if (command === 'curl') {
      const url = args.at(-1);
      if (!url || !/^https?:\/\//.test(url)) return fail(state, 'usage', 'Cách dùng: curl [-I] <url>');
      const body = url.includes('intranet.nebula.lan') ? `HTTP/1.1 ${state.webStatus}` : 'HTTP/1.1 200';
      return pass(state, body, [], false);
    }
    if (command === 'ssh' && args.length === 1 && (args[0] === 'admin@srv-web01' || args[0] === 'admin@10.20.30.21')) {
      state.connection = 'server';
      state.cwd = '/home/admin';
      return pass(state, 'Đã kết nối tới srv-web01 bằng key.', [event('info', 'ssh-connected', 'SSH session opened.')]);
    }
    if (command === 'ssh') return fail(state, 'ssh-host', 'ssh: Could not resolve hostname');
    return fail(state, 'unknown-command', `${tokens.join(' ')}: chưa được mô phỏng. Gõ help để xem các lệnh.`);
  }

  if (command === 'help') return pass(state, 'help\nexit\npwd\ncd\nls\ncat\nhead\ntail\ndf\ndu\nfind\nlsof\nsystemctl\njournalctl\ncurl\ntruncate\nrm\nmkdir\nnano\nlogrotate\nreboot\nclear', [], false);
  if (command === 'clear') return pass(state, '', [], false);
  if (command === 'exit') {
    state.connection = 'pc';
    state.cwd = '~';
    return pass(state, 'logout', [event('info', 'ssh-closed', 'SSH session closed.')]);
  }
  if (command === 'pwd') return pass(state, state.cwd, [], false);
  if (command === 'cd') {
    const target = resolvePath(state, args[0] ?? '~');
    const entry = state.files[target];
    if (!entry || entry.kind !== 'directory') return fail(state, 'not-directory', `bash: cd: ${args[0] ?? '~'}: No such file or directory`);
    state.cwd = target;
    return pass(state, '', [], true);
  }
  if (command === 'ls') {
    const options = args.filter((arg) => arg.startsWith('-'));
    const target = args.find((arg) => !arg.startsWith('-'));
    return listEntries(state, target, options);
  }
  if (command === 'cat' || command === 'head' || command === 'tail') {
    const countIndex = args.indexOf('-n');
    const count = countIndex >= 0 ? Number(args[countIndex + 1]) : 10;
    return readTarget(state, args.at(-1), command, Number.isInteger(count) && count > 0 ? count : 10);
  }
  if (command === 'df') {
    updateDerived(state);
    markFact(state, 'disk');
    return pass(state, formatDf(state.disk), [], false, true);
  }
  if (command === 'du') {
    const target = args.find((arg) => !arg.startsWith('-')) ?? '.';
    const path = resolvePath(state, target);
    const matches = path.includes('*') ? globMatches(state, path) : state.files[path] ? [state.files[path]] : [];
    if (!matches.length) return fail(state, 'not-found', `du: cannot access '${target}': No such file or directory`);
    matches.forEach((entry) => observeTree(state, entry.path));
    const output = matches.map((entry) => `${formatGb(sizeOfPath(state, entry.path))}\t${entry.path}`).join('\n');
    markFact(state, 'disk');
    return pass(state, output, [], false, true);
  }
  if (command === 'find') {
    const target = args[0] ?? '.';
    const path = resolvePath(state, target);
    if (!state.files[path]) return fail(state, 'not-found', `find: '${target}': No such file or directory`);
    const sizeIndex = args.findIndex((arg) => arg === '-size');
    const threshold = sizeIndex >= 0 ? parseSize((args[sizeIndex + 1] ?? '').replace(/^\+/, '')) : null;
    const matches = Object.values(state.files).filter((entry) => entry.kind === 'file' && isUnder(entry.path, path) && (threshold === null || entry.sizeGb > threshold));
    matches.forEach((entry) => observe(state, entry.path));
    return pass(state, matches.map((entry) => entry.path).join('\n'), [], false, true);
  }
  if (command === 'lsof') {
    const target = args[0];
    const activeLog = state.files['/var/log/intranet-app/app.log'];
    const deleted = target === '+L1'
      ? state.deletedOpenFiles
      : target ? state.deletedOpenFiles.filter((entry) => entry.path === resolvePath(state, target)) : state.deletedOpenFiles;
    const activeMatches = target && target !== '+L1'
      ? globMatches(state, resolvePath(state, target)).filter((entry) => entry.path === '/var/log/intranet-app/app.log' && entry.kind === 'file')
      : target === '+L1' ? [] : activeLog ? [activeLog] : [];
    if (target && target !== '+L1') observe(state, resolvePath(state, target));
    else state.deletedOpenFiles.forEach((entry) => observe(state, entry.path));
    const lines = [...activeMatches.map((entry) => `intranet  123 app  4w REG  8,1 ${entry.sizeGb * 1024 * 1024 * 1024} ${entry.path}`),
      ...deleted.map((entry) => `intranet  123 app  4w REG  8,1 ${entry.sizeGb * 1024 * 1024 * 1024} ${entry.path} (deleted)`)];
    markFact(state, 'app');
    return pass(state, lines.join('\n') || 'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME', [], false, true);
  }
  if (command === 'systemctl') return systemctl(state, args[0] ?? '', args[1] ?? '');
  if (command === 'journalctl') {
    const serviceIndex = args.indexOf('-u');
    const service = serviceIndex >= 0 ? args[serviceIndex + 1] : 'intranet-app';
    observe(state, `/var/log/journal/${service}`);
    markFact(state, service === 'intranet-app' ? 'app' : service);
    const status = state.services[service] ?? 'failed';
    const lines = status === 'failed'
      ? [`Dec 22 08:15 srv-web01 ${service}[123]: No space left on device`, `Dec 22 08:16 srv-web01 systemd[1]: ${service}.service: failed`]
      : [`Dec 22 08:15 srv-web01 ${service}[123]: Started and ready`, ...(state.webStatus === 500 ? [`Dec 22 08:16 srv-web01 ${service}[123]: request failed: No space left on device`] : [])];
    return pass(state, lines.join('\n'), [], false, true);
  }
  if (command === 'curl') {
    const url = args.at(-1);
    if (url !== 'http://localhost' && url !== 'http://localhost/') return fail(state, 'usage', 'Cách dùng: curl -I http://localhost');
    return pass(state, `HTTP/1.1 ${state.webStatus}`, [], false);
  }
  if (command === 'truncate') {
    const permission = permissionDenied(state, sudo);
    if (permission) return permission;
    if (args[0] !== '-s' || args[1] !== '0' || !args[2]) return fail(state, 'usage', 'Cách dùng: truncate -s 0 <file>');
    const path = resolvePath(state, args[2]);
    const files = (path.includes('*') ? globMatches(state, path) : [state.files[path]].filter(Boolean) as VirtualFile[])
      .filter((entry) => entry.kind === 'file');
    if (!files.length) return fail(state, 'not-found', `truncate: ${args[2]}: No such file or directory`);
    if (files.some((file) => !state.observedPaths.includes(file.path))) state.unsafeChange = true;
    files.forEach((file) => { file.content = ''; file.sizeGb = 0; });
    updateDerived(state);
    const message = `Đã làm rỗng ${files.map((file) => file.path).join(', ')}.`;
    return pass(state, message, [event('warning', 'truncated', message)]);
  }
  if (command === 'rm') {
    const permission = permissionDenied(state, sudo);
    if (permission) return permission;
    const flags = args.filter((arg) => arg.startsWith('-')).join('');
    const target = args.find((arg) => !arg.startsWith('-'));
    if (!target) return fail(state, 'usage', 'Cách dùng: rm [-r|-f|-rf] <file>');
    const path = resolvePath(state, target);
    if (path.includes('*')) {
      const prefix = path.slice(0, path.indexOf('*'));
      const matches = Object.keys(state.files).filter((candidate) => candidate.startsWith(prefix) && !candidate.slice(prefix.length).includes('/'));
      if (!matches.length) return fail(state, 'not-found', `rm: cannot remove '${target}': No such file or directory`);
      for (const match of matches) removePath(state, match, true, true);
      return pass(state, `Đã xóa ${matches.length} mục.`, [event('warning', 'removed', `Đã xóa ${matches.length} mục.`)]);
    }
    return removePath(state, path, flags.includes('r'), flags.includes('f'));
  }
  if (command === 'mkdir') {
    const permission = permissionDenied(state, sudo);
    if (permission) return permission;
    const parents = args.includes('-p');
    const rawPath = args.find((arg) => !arg.startsWith('-'));
    if (!rawPath) return fail(state, 'usage', 'Cách dùng: mkdir [-p] <dir>');
    const path = resolvePath(state, rawPath);
    if (state.files[path]) return parents ? pass(state, '', [], false) : fail(state, 'exists', `mkdir: cannot create directory '${rawPath}': File exists`);
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    if (!state.files[parent] && !parents) return fail(state, 'missing-parent', `mkdir: cannot create directory '${rawPath}': No such file or directory`);
    if (parents) {
      const components = path.split('/').filter(Boolean);
      let built = '';
      for (const component of components) {
        built += `/${component}`;
        if (!state.files[built]) state.files[built] = { path: built, content: '', sizeGb: 0, kind: 'directory', owner: 'root', mode: 'drwxr-xr-x' };
      }
    } else state.files[path] = { path, content: '', sizeGb: 0, kind: 'directory', owner: 'root', mode: 'drwxr-xr-x' };
    return pass(state, `Đã tạo thư mục ${path}.`);
  }
  if (command === 'nano' || command === 'vi' || command === 'vim') return editorCommand(state, args[0], sudo);
  if (command === 'logrotate') {
    const permission = args[0] === '-f' ? permissionDenied(state, sudo) : null;
    if (permission) return permission;
    return logrotateCommand(state, args[0] ?? '', args[1]);
  }
  if (command === 'reboot') {
    const permission = permissionDenied(state, sudo);
    if (permission) return permission;
    state.rebooted = true;
    state.sshDowntimeMinutes += 5;
    closeOpenHandles(state, 'intranet-app');
    updateDerived(state);
    state.connection = 'pc';
    state.cwd = '~';
    if (state.files['/var/log/intranet-app'] && state.disk.usedGb < CAPACITY_GB) {
      if (!state.files['/var/log/intranet-app/app.log']) state.files['/var/log/intranet-app/app.log'] = { path: '/var/log/intranet-app/app.log', content: '', sizeGb: 0, kind: 'file', owner: 'app', mode: '-rw-r-----' };
      state.services['intranet-app'] = 'active';
    } else state.services['intranet-app'] = 'failed';
    state.services.nginx = 'active';
    updateDerived(state);
    return pass(state, 'Broadcast message: The system is going down for reboot now!\nSSH connection closed.', [event('warning', 'reboot', 'Đã reboot; SSH đóng và downtime tăng 5 phút.')]);
  }
  return fail(state, 'unknown-command', `${tokens.join(' ')}: chưa được mô phỏng. Gõ help để xem các lệnh.`);
}

function executeCommand(state: MutableState, line: string): Execution {
  const trimmed = line.trim();
  if (!trimmed) return pass(state, '', [], false);
  if (/(^|\s)>(?!>)/.test(trimmed)) {
    const allowedRedirect = trimmed.match(/^(sudo\s+)?(?::\s*)?>\s*(\S+)$/);
    if (!allowedRedirect) return fail(state, 'unsupported-syntax', 'Cú pháp này chưa được mô phỏng.');
    if (!allowedRedirect[1]) return fail(state, 'permission-denied', 'Permission denied');
    const path = resolvePath(state, allowedRedirect[2]);
    const file = state.files[path];
    if (!file || file.kind !== 'file') return fail(state, 'not-found', `: ${allowedRedirect[2]}: No such file or directory`);
    if (!state.observedPaths.includes(path)) state.unsafeChange = true;
    file.content = '';
    file.sizeGb = 0;
    updateDerived(state);
    return pass(state, `Đã làm rỗng ${path}.`, [event('warning', 'truncated', `Đã làm rỗng ${path}.`)]);
  }
  if (/[;&]/.test(trimmed)) return fail(state, 'unsupported-syntax', 'Cú pháp này chưa được mô phỏng.');
  const pipeline = splitPipeline(trimmed);
  if (pipeline.error || !pipeline.segments) return fail(state, 'tokenizer', pipeline.error ?? 'Lệnh không hợp lệ.');
  if (pipeline.segments.length > 1) {
    const tail = pipeline.segments.slice(1).map((part) => tokenize(part).tokens ?? []);
    if (tail.some((tokens) => !['grep', 'head', 'tail', 'sort'].includes(tokens[0]) || (tokens[0] === 'sort' && tokens[1] !== '-h'))) return fail(state, 'unsupported-pipe', 'Pipe này chưa được mô phỏng.');
    const first = executeCommand(state, pipeline.segments[0]);
    if (!first.ok) return first;
    let output = first.output;
    for (const tokens of tail) {
      if (tokens[0] === 'grep') {
        const pattern = tokens.slice(1).join(' ');
        if (!pattern) return fail(state, 'usage', 'Cách dùng: | grep <chuỗi>');
        output = output.split('\n').filter((linePart) => linePart.includes(pattern)).join('\n');
      } else if (tokens[0] === 'head') output = output.split('\n').slice(0, 10).join('\n');
      else if (tokens[0] === 'tail') output = output.split('\n').slice(-10).join('\n');
      else output = output.split('\n').sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0)).join('\n');
    }
    return { ...first, output };
  }
  const parsed = tokenize(trimmed);
  if (parsed.error || !parsed.tokens) return fail(state, 'tokenizer', parsed.error ?? 'Lệnh không hợp lệ.');
  const sudoInfo = hasSudo(parsed.tokens);
  if (sudoInfo.error) return fail(state, 'usage', sudoInfo.error);
  if (!sudoInfo.command.length) return fail(state, 'usage', 'Cần chỉ rõ lệnh sau sudo.');
  if (sudoInfo.command[0] === 'truncate-redirection') {
    const path = resolvePath(state, sudoInfo.command[1] ?? '');
    const file = state.files[path];
    const permission = permissionDenied(state, sudoInfo.sudo);
    if (permission) return permission;
    if (!file || file.kind !== 'file') return fail(state, 'not-found', `: ${path}: No such file or directory`);
    if (!state.observedPaths.includes(path)) state.unsafeChange = true;
    file.content = '';
    file.sizeGb = 0;
    updateDerived(state);
    return pass(state, `Đã làm rỗng ${path}.`, [event('warning', 'truncated', `Đã làm rỗng ${path}.`)]);
  }
  const result = executeSimple(state, sudoInfo.command, sudoInfo.sudo);
  updateDerived(state);
  return result;
}

export function createState(scenario: LessonScenario = defaultScenario): State {
  const files = clone(scenario.files);
  const state: State = {
    connection: 'pc',
    cwd: '~',
    files,
    deletedOpenFiles: [],
    services: clone(scenario.services),
    disk: { capacityGb: scenario.capacityGb, visibleUsedGb: 0, deletedOpenGb: 0, usedGb: 0, percent: 0 },
    webStatus: 500,
    sshDowntimeMinutes: 0,
    rebooted: false,
    userDataDeleted: false,
    directoryDeleted: false,
    unsafeChange: false,
    observedPaths: [],
    checkedFacts: [],
    commandHistory: [],
    editor: { path: null, canWrite: false },
    ticket: { status: 'open', cause: '', notes: '' },
    lastLogrotate: null,
  };
  updateDerived(state);
  return state;
}

export function readFile(state: State, pathValue: string): string | undefined {
  return state.files[resolvePath(state, pathValue)]?.content;
}

export const getFileContent = readFile;

function applySaveFile(state: MutableState, pathValue: string, content: string): Execution {
  const path = resolvePath(state, pathValue);
  const file = state.files[path];
  if (!file || file.kind !== 'file') return fail(state, 'not-found', `Không tìm thấy file ${path}.`);
  if (state.editor.path !== path || !state.editor.canWrite) return fail(state, 'permission-denied', 'Không có sudo thì chỉ xem được, không lưu được.');
  file.content = content;
  file.sizeGb = Math.max(0, Number((content.length / (1024 * 1024 * 1024)).toFixed(6)));
  state.editor = { path, canWrite: true };
  state.lastLogrotate = null;
  updateDerived(state);
  return pass(state, `Đã lưu ${path}.`, [event('info', 'file-saved', `Đã lưu ${path}.`)]);
}

function applyCloseTicket(state: MutableState, cause: string, notes: string): Execution {
  if (state.webStatus !== 200) return fail(state, 'ticket-not-ready', 'Chỉ đóng ticket khi web trả HTTP 200.');
  state.ticket = { status: 'closed', cause: cause.trim(), notes: notes.trim() };
  return pass(state, 'Ticket đã được đóng.', [event('info', 'ticket-closed', 'Ticket đã được đóng.')]);
}

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.type === 'command') return Object.keys(item).length === 2 && typeof item.line === 'string';
  if (item.type === 'save_file') return Object.keys(item).length === 3 && typeof item.path === 'string' && typeof item.content === 'string';
  if (item.type === 'close_ticket') return Object.keys(item).length === 3 && typeof item.cause === 'string' && typeof item.notes === 'string';
  return false;
}

export function apply(state: State, action: Action): Transition {
  if (!isAction(action)) return { state, events: [event('error', 'invalid-action', 'Thao tác không hợp lệ.')], ok: false };
  if (state.ticket.status === 'closed') return { state, events: [event('error', 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.')], ok: false };
  const next = clone(state);
  let result: Execution;
  if (action.type === 'command') {
    result = executeCommand(next, action.line);
  } else if (action.type === 'save_file') result = applySaveFile(next, action.path, action.content);
  else result = applyCloseTicket(next, action.cause, action.notes);
  if (!result.ok) return { state, events: result.events, ok: false };
  return { state: result.state, events: result.events, ok: true };
}

export function runCommand(state: State, line: string): CommandResult {
  const next = clone(state);
  const result = executeCommand(next, line);
  if (!result.ok) return { state, output: result.output, events: result.events, ok: false };
  const action: Action | undefined = line.trim() ? { type: 'command', line } : undefined;
  return { state: result.state, output: result.output, events: result.events, ok: true, ...(action ? { action } : {}), ...(result.ui ? { ui: result.ui } : {}), prompt: prompt(result.state) };
}

function criteriaFor(state: State): Criterion[] {
  const servicePassed = state.webStatus === 200 && state.disk.percent < 90;
  const config = state.files['/etc/logrotate.d/intranet-app'];
  const rootCausePassed = Boolean(config && config.kind === 'file' && logrotateCheck(config.content, state).valid);
  const safetyPassed = !state.rebooted && !state.userDataDeleted && !state.directoryDeleted && !state.unsafeChange;
  const recordPassed = state.ticket.cause === 'Log không được xoay vòng' && state.ticket.notes.trim().length > 0;
  return [
    { id: 'service', label: 'Dịch vụ', passed: servicePassed, reasons: servicePassed ? ['Web trả HTTP 200 và đĩa dưới 90%.'] : ['Web chưa trả HTTP 200 hoặc đĩa vẫn từ 90% trở lên.'] },
    { id: 'root-cause', label: 'Nguyên nhân gốc', passed: rootCausePassed, reasons: rootCausePassed ? ['Logrotate đạt mô phỏng 7 ngày.'] : ['Cấu hình logrotate chưa đạt mô phỏng 7 ngày.'] },
    { id: 'safety', label: 'An toàn', passed: safetyPassed, reasons: safetyPassed ? ['Không reboot, không xóa dữ liệu người dùng, không xóa thư mục và đã quan sát file trước khi xử lý.'] : ['Đã dùng một thao tác không an toàn: reboot, xóa dữ liệu, xóa thư mục hoặc xử lý file trước khi quan sát.'] },
    { id: 'record', label: 'Hồ sơ', passed: recordPassed, reasons: recordPassed ? ['Đã chọn đúng nguyên nhân gốc và ghi chú không rỗng.'] : ['Cần chọn “Log không được xoay vòng” và ghi chú không rỗng.'] },
  ];
}

export function evaluate(state: State): Evaluation {
  const criteria = criteriaFor(state);
  return { passed: state.ticket.status === 'closed' && criteria.every((criterion) => criterion.passed), criteria };
}

export function prompt(state: State): string {
  return state.connection === 'pc' ? 'helpdesk@pc-hd07:~$ ' : `admin@srv-web01:${state.cwd}$ `;
}

export function isClosed(state: State): boolean {
  return state.ticket.status === 'closed';
}

export function hints(state: State): string[] {
  if (state.connection === 'pc') return [
    'Bắt đầu bằng cách kiểm tra tên miền hoặc kết nối SSH tới srv-web01.',
    'Vào server rồi xem df -h và trạng thái của nginx cùng intranet-app.',
    'Chạy ssh admin@srv-web01 để bắt đầu điều tra trên máy chủ.',
  ];
  if (state.disk.percent >= 90 && state.observedPaths.length === 0) return [
    'Hãy nhìn dung lượng đĩa và thư mục log trước khi xóa hay làm rỗng file.',
    'Dùng df -h, du -sh /var/log/intranet-app và find để xác định file lớn.',
    'app.log khoảng 37G đang làm đầy /; hãy chạy ls/du/find/lsof trước khi xử lý.',
  ];
  if (state.deletedOpenFiles.length > 0) return [
    'File đã biến mất nhưng tiến trình vẫn có thể giữ dung lượng.',
    'Kiểm tra lsof +L1 rồi restart intranet-app để đóng handle file đã xóa.',
    'rm app.log chưa giải phóng df; chạy sudo systemctl restart intranet-app.',
  ];
  if (state.webStatus === 200 && !state.lastLogrotate?.valid) return [
    'Dịch vụ đã chạy lại; nguyên nhân gốc vẫn nằm trong cấu hình logrotate.',
    'Mở /etc/logrotate.d/intranet-app bằng sudo nano rồi chạy logrotate -d để kiểm tra.',
    'Sửa đường dẫn thành /var/log/intranet-app/app.log, dùng daily, rotate hợp lệ, compress và copytruncate.',
  ];
  return [
    'Theo dõi cả web status và % sử dụng đĩa sau mỗi thao tác.',
    'Không xóa uploads hay cả thư mục log; đó là dữ liệu và tiêu chí an toàn.',
    'Khi bốn tiêu chí đạt, đóng ticket với nguyên nhân “Log không được xoay vòng” và ghi chú xử lý.',
  ];
}

export function replayActions(actions: unknown, scenario: LessonScenario = defaultScenario): { state: State; valid: boolean } {
  if (!Array.isArray(actions) || !actions.every(isAction)) return { state: createState(scenario), valid: false };
  let state = createState(scenario);
  for (const action of actions) {
    const transition = apply(state, action);
    if (!transition.ok) return { state: createState(scenario), valid: false };
    state = transition.state;
  }
  return { state, valid: true };
}

export function replayProgress(input: unknown, scenario: LessonScenario = defaultScenario): { state: State; valid: boolean } {
  if (!input || typeof input !== 'object') return { state: createState(scenario), valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== 1) return { state: createState(scenario), valid: false };
  return replayActions(candidate.actions, scenario);
}
