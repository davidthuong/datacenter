import type { State } from './types';
import { backupCommand, installPackage, serviceStatus, startService, stopService } from './backup-service';
import { dateLine } from './clock';
import { blkid, df, eraseDevice, findmnt, findPartition, lsblk } from './disks';
import { configurationChanged, entryAt, expandGlob, FSTAB, HOME, isUnder, join, locate, makeDirectory, moveTree, nameOf, namesIn, removeTree, resolvePath, writeProblem, writeText } from './filesystem';
import { fstabText, mountAll, mountEntry, parseFstab } from './fstab';
import { applyNetwork, boot } from './machine';
import { answers, isHostname, isIpv4, lookUpHost } from './network';
import { backupRecord, LAPTOP_IP } from './scenario';
import { notSimulated, splitPipes, splitWords, UNCLOSED_QUOTE, unquotedPart } from './shell-words';

export interface CommandOutcome { ok: boolean; output: string; ui?: string }
interface Context { state: State; sudo: boolean }
type Command = (context: Context, args: string[]) => CommandOutcome;

const ok = (output = ''): CommandOutcome => ({ ok: true, output });
const no = (output: string): CommandOutcome => ({ ok: false, output });
const UNIT = 'nebula-backup';
const STALE_FSTAB = "mount: (hint) your fstab has been modified, but systemd still uses\n       the old version; use 'systemctl daemon-reload' to reload.";

const HELP = `Xem
  pwd, cd, ls [-l|-la], cat, head, tail
  lsblk [-f], blkid, df -h, findmnt, mount     ổ đĩa và điểm gắn
  ip a, ip r, hostname, hostnamectl, ping, date
  systemctl status nebula-backup               cũng có is-active, is-enabled
  journalctl -u nebula-backup
  nebula-backup status | snapshots | check
Sửa (thêm sudo ở đầu)
  mkdir [-p], cp, mv, rm [-r|-f]
  nano <file>
  echo '…' | sudo tee -a <file>                thêm một dòng vào cuối file
  mount -a, mount <nguồn> <thư mục>, umount <thư mục>
  mkfs.xfs, mkfs.ext4, wipefs -a               xoá sạch một phân vùng
  dnf install [-y] nebula-backup
  systemctl start | stop | restart | enable [--now] | disable [--now]
  systemctl daemon-reload
  hostnamectl set-hostname <tên>
  nebula-backup run                            backup ngay, không chờ tới lịch
  reboot, poweroff
Khác
  … | grep, … | head, … | tail, exit, clear, help`;

/** Separates `-x` flags from the rest and refuses flags this lesson does not know. */
function readFlags(command: string, args: string[], known: string): { flags: string; rest: string[]; refusal: CommandOutcome | null } {
  const flags = args.filter((arg) => /^-[a-zA-Z]+$/.test(arg)).map((arg) => arg.slice(1)).join('');
  const rest = args.filter((arg) => !/^-[a-zA-Z]+$/.test(arg));
  const unknown = rest.find((arg) => arg.startsWith('--')) ?? [...flags].filter((flag) => !known.includes(flag)).map((flag) => `-${flag}`)[0];
  return { flags, rest, refusal: unknown ? no(notSimulated(`${command} ${unknown}`)) : null };
}

const userOwns = (state: State, path: string) => {
  const place = locate(state, path);
  return place.partition === 'root' && ['/tmp', HOME].some((directory) => isUnder(place.path, directory) && place.path !== directory);
};
const mayWrite = ({ state, sudo }: Context, path: string) => sudo || userOwns(state, path);
const words = (command: string, target: string, problem: string) => `${command}: ${target}: ${problem}`;

const cat: Command = ({ state }, args) => {
  if (!args.length) return no('Cách dùng: cat <file>');
  const texts: string[] = [];
  for (const arg of args.flatMap((item) => expandGlob(state, item))) {
    const entry = entryAt(state, resolvePath(state, arg));
    if (!entry) return no(words('cat', arg, 'No such file or directory'));
    if (entry.kind === 'directory') return no(words('cat', arg, 'Is a directory'));
    if (entry.content.includes('\0')) return no(`${arg} là file dữ liệu của kho backup, không phải file chữ.`);
    texts.push(entry.content.replace(/\n$/, ''));
  }
  return ok(texts.join('\n'));
};

const ls: Command = ({ state }, args) => {
  const { flags, rest, refusal } = readFlags('ls', args, 'lah1');
  if (refusal) return refusal;
  const long = flags.includes('l');
  const line = (path: string, name: string) => {
    if (!long) return name;
    const entry = entryAt(state, path)!;
    return `${entry.kind === 'directory' ? 'drwxr-xr-x' : '-rw-r--r--'} 1 root root ${String(entry.kind === 'directory' ? 4096 : entry.content.length).padStart(5)} ${name}`;
  };
  const targets = rest.length ? rest.flatMap((item) => expandGlob(state, item)) : ['.'];
  const blocks: string[] = [];
  for (const target of targets) {
    const path = resolvePath(state, target);
    if (/^\/(dev|proc|sys|usr|run)(\/|$)/.test(path)) return no(`${path}: bài này không mô phỏng thư mục đó. Xem ổ đĩa bằng lsblk -f hoặc blkid.`);
    const entry = entryAt(state, path);
    if (!entry) return no(`ls: cannot access '${target}': No such file or directory`);
    const listing = entry.kind === 'file' ? line(path, target) : namesIn(state, path).map((name) => line(join(path, name), name)).join(long || flags.includes('1') ? '\n' : '  ');
    blocks.push(targets.length > 1 && entry.kind === 'directory' ? `${target}:\n${listing}` : listing);
  }
  return ok(blocks.join('\n'));
};

const cd: Command = ({ state }, args) => {
  if (args.length > 1) return no('-bash: cd: too many arguments');
  const path = resolvePath(state, args[0] ?? '~');
  const entry = entryAt(state, path);
  if (entry?.kind !== 'directory') return no(`-bash: cd: ${args[0]}: ${entry ? 'Not a directory' : 'No such file or directory'}`);
  if (state.session.kind === 'server') state.session.cwd = path;
  return ok();
};

const mkdir: Command = (context, args) => {
  const { state } = context;
  const { flags, rest, refusal } = readFlags('mkdir', args, 'pv');
  if (refusal) return refusal;
  if (!rest.length) return no('Cách dùng: sudo mkdir [-p] <thư mục>');
  for (const target of rest) {
    const path = resolvePath(state, target);
    const problem = mayWrite(context, path) ? makeDirectory(state, path, flags.includes('p')) : 'Permission denied';
    if (problem) return no(`mkdir: cannot create directory '${target}': ${problem}`);
  }
  return ok();
};

/** Splits `a b target` for cp and mv, with the final path of every source. */
function destinations(state: State, command: string, rest: string[]): CommandOutcome | { from: string; to: string; shown: string }[] {
  const sources = rest.slice(0, -1).flatMap((item) => expandGlob(state, item));
  if (!sources.length) return no(`Cách dùng: sudo ${command} <nguồn> <đích>`);
  const target = resolvePath(state, rest.at(-1)!);
  const intoDirectory = entryAt(state, target)?.kind === 'directory';
  if (!intoDirectory && (sources.length > 1 || rest.at(-1)!.endsWith('/'))) return no(`${command}: target '${rest.at(-1)}': No such file or directory`);
  const pairs = [];
  for (const shown of sources) {
    const from = resolvePath(state, shown);
    if (!entryAt(state, from)) return no(`${command}: cannot stat '${shown}': No such file or directory`);
    const to = intoDirectory ? join(target, nameOf(from)) : target;
    if (from === to) return no(`${command}: '${shown}' and '${to}' are the same file`);
    pairs.push({ from, to, shown });
  }
  return pairs;
}

const cp: Command = (context, args) => {
  const { state } = context;
  const { flags, rest, refusal } = readFlags('cp', args, 'aprRvf');
  if (refusal) return refusal;
  const pairs = destinations(state, 'cp', rest);
  if (!Array.isArray(pairs)) return pairs;
  const copy = (from: string, to: string): string | null => {
    const entry = entryAt(state, from)!;
    if (!mayWrite(context, to)) return `cannot create regular file '${to}': Permission denied`;
    if (entry.kind === 'file') {
      if (entry.content.includes('\0')) return `'${from}': bài này không mô phỏng việc chép kho backup`;
      const problem = writeText(state, to, entry.content);
      return problem && `cannot create regular file '${to}': ${problem}`;
    }
    if (!/[arR]/.test(flags)) return `-r not specified; omitting directory '${from}'`;
    if (isUnder(to, from)) return `cannot copy a directory, '${from}', into itself`;
    const problem = makeDirectory(state, to, true);
    if (problem) return `cannot create directory '${to}': ${problem}`;
    for (const name of namesIn(state, from)) {
      const inner = copy(join(from, name), join(to, name));
      if (inner) return inner;
    }
    return null;
  };
  for (const { from, to } of pairs) {
    const problem = copy(from, to);
    if (problem) return no(`cp: ${problem}`);
  }
  return ok();
};

const mv: Command = (context, args) => {
  const { state } = context;
  const { rest, refusal } = readFlags('mv', args, 'vf');
  if (refusal) return refusal;
  const pairs = destinations(state, 'mv', rest);
  if (!Array.isArray(pairs)) return pairs;
  for (const { from, to, shown } of pairs) {
    if (entryAt(state, to)?.kind === 'directory') return no(`mv: cannot overwrite '${to}': Directory not empty`);
    const problem = mayWrite(context, from) && mayWrite(context, to) ? moveTree(state, from, to) : 'Permission denied';
    if (problem) return no(`mv: cannot move '${shown}' to '${to}': ${problem}`);
  }
  return ok();
};

const rm: Command = (context, args) => {
  const { state } = context;
  const { flags, rest, refusal } = readFlags('rm', args, 'rRfv');
  if (refusal) return refusal;
  if (!rest.length) return no('Cách dùng: sudo rm [-r] [-f] <file>');
  const problems: string[] = [];
  let changed = false;
  for (const target of rest.flatMap((item) => expandGlob(state, item))) {
    const path = resolvePath(state, target);
    const entry = entryAt(state, path);
    if (!entry) { if (!flags.includes('f')) problems.push(`rm: cannot remove '${target}': No such file or directory`); continue; }
    if (entry.kind === 'directory' && !/r/i.test(flags)) { problems.push(`rm: cannot remove '${target}': Is a directory`); continue; }
    if (!mayWrite(context, path)) { problems.push(`rm: cannot remove '${target}': Permission denied`); continue; }
    const result = removeTree(state, path);
    changed ||= result.changed;
    if (result.problem) problems.push(`rm: cannot remove '${target}': ${result.problem}`);
  }
  return { ok: changed || !problems.length, output: problems.join('\n') };
};

const nano: Command = (context, args) => {
  const { state } = context;
  if (args.length !== 1 || args[0].startsWith('-')) return no('Cách dùng: sudo nano <file>');
  const path = resolvePath(state, args[0]);
  const entry = entryAt(state, path);
  if (entry?.kind === 'directory') return no(`${args[0]} là thư mục.`);
  if (entry?.content.includes('\0')) return no(`${args[0]} là file dữ liệu của kho backup, không phải file chữ.`);
  const problem = mayWrite(context, path) ? writeProblem(state, path) : 'Permission denied';
  if (!entry && problem) return no(`${args[0]}: ${problem}`);
  state.system!.editor = { path, canWrite: problem === null };
  return { ok: true, output: problem ? `${path}: mở để xem, không lưu được (${problem})` : `Đang mở ${path}`, ui: `${problem ? 'view' : 'edit'}:${path}` };
};

function tee(context: Context, args: string[], input: string): CommandOutcome {
  const { state } = context;
  const append = args[0] === '-a' || args[0] === '--append';
  const files = append ? args.slice(1) : args;
  if (files.length !== 1 || files[0].startsWith('-')) return no("Cách dùng: echo '…' | sudo tee [-a] <file>");
  const path = resolvePath(state, files[0]);
  if (!mayWrite(context, path)) return no(`tee: ${files[0]}: Permission denied`);
  const before = append ? entryAt(state, path)?.content ?? '' : '';
  const problem = writeText(state, path, `${before}${before && !before.endsWith('\n') ? '\n' : ''}${input}\n`);
  return problem ? no(`tee: ${files[0]}: ${problem}`) : ok(input);
}

function echoText(args: string[]): string {
  if (args[0] === '-e') return args.slice(1).join(' ').replaceAll('\\n', '\n').replaceAll('\\t', '\t');
  return (args[0] === '-n' ? args.slice(1) : args).join(' ');
}

const mount: Command = ({ state, sudo }, args) => {
  const system = state.system!;
  if (!args.length) {
    return ok(findmnt(state, null).split('\n').slice(1).map((row) => row.trim().split(/\s+/)).map(([target, source, type, options]) => `${source} on ${target} type ${type} (${options})`).join('\n'));
  }
  let type = 'auto';
  let options = 'defaults';
  let all = false;
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '-a') all = true;
    else if (args[index] === '-t') { index += 1; type = args[index] ?? ''; }
    else if (args[index] === '-o') { index += 1; options = args[index] ?? ''; }
    else if (args[index].startsWith('-')) return no(notSimulated(`mount ${args[index]}`));
    else rest.push(args[index]);
  }
  if (!type || !options || (all ? rest.length > 0 : rest.length < 1 || rest.length > 2)) return no('Cách dùng: sudo mount -a, sudo mount <nguồn> <thư mục> hoặc sudo mount <thư mục>');
  if (!sudo) return no(`mount: ${rest.at(-1) ?? ''}${rest.length ? ': ' : ''}must be superuser to use mount.`);
  const hint = system.fstabEdited ? [STALE_FSTAB] : [];
  if (all) return ok([...mountAll(state), ...hint].join('\n'));
  if (rest.length === 2) {
    const problem = mountEntry(state, { line: 0, source: rest[0], target: resolvePath(state, rest[1]), type, options: options.split(',') });
    return problem ? no(problem) : ok(hint.join('\n'));
  }
  const wanted = rest[0].startsWith('/dev/') || /^(UUID|LABEL)=/.test(rest[0]) ? null : resolvePath(state, rest[0]);
  const entry = parseFstab(fstabText(state)).entries.find((item) => (wanted ? item.target === wanted : item.source === rest[0]));
  if (!entry) return no(`mount: ${rest[0]}: can't find in ${FSTAB}.`);
  const problem = mountEntry(state, entry);
  return problem ? no(problem) : ok(hint.join('\n'));
};

const umount: Command = ({ state, sudo }, args) => {
  if (args.length !== 1 || args[0].startsWith('-')) return no('Cách dùng: sudo umount <thư mục>');
  if (!sudo) return no(`umount: ${args[0]}: must be superuser to unmount.`);
  const { mounts, service } = state.system!;
  const source = findPartition(state, args[0]);
  const target = source ? null : resolvePath(state, args[0]);
  const index = mounts.map((item) => (source ? item.source === source.id : item.target === target)).lastIndexOf(true);
  if (index < 0) return no(`umount: ${args[0]}: not mounted.`);
  const found = mounts[index];
  const { loaded } = service;
  const serviceInside = loaded !== null && (loaded.volume === 'data') === (found.source === 'data') && isUnder(loaded.repo, found.target);
  const sessionInside = state.session.kind === 'server' && locate(state, state.session.cwd).mount === found;
  const mountInside = mounts.some((item, position) => position > index && item !== found && isUnder(item.target, found.target));
  if (found.target === '/' || serviceInside || sessionInside || mountInside) return no(`umount: ${found.target}: target is busy.`);
  mounts.splice(index, 1);
  return ok();
};

const erase = (tool: 'mkfs.xfs' | 'mkfs.ext4' | 'wipefs'): Command => ({ state, sudo }, args) => {
  let label: string | null = null;
  let force = false;
  let wipeAll = false;
  const devices: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === (tool === 'mkfs.ext4' ? '-F' : '-f')) force = true;
    else if (args[index] === '-a' && tool === 'wipefs') wipeAll = true;
    else if (args[index] === '-L' && tool !== 'wipefs') { index += 1; label = args[index] ?? null; }
    else if (args[index].startsWith('-')) return no(notSimulated(`${tool} ${args[index]}`));
    else devices.push(args[index]);
  }
  if (devices.length !== 1 || (tool === 'wipefs' && !wipeAll)) return no(`Cách dùng: sudo ${tool}${tool === 'wipefs' ? ' -a' : ''} <phân vùng>`);
  if (!sudo) return no(`${tool}: ${devices[0]}: Permission denied`);
  const { erased, output } = eraseDevice(state, tool, devices[0], { force, label });
  return { ok: erased, output };
};

const systemctl: Command = (context, args) => {
  const { state, sudo } = context;
  const now = args.includes('--now');
  const unknown = args.find((arg) => arg.startsWith('-') && arg !== '--now' && arg !== '--no-pager');
  if (unknown) return no(notSimulated(`systemctl ${unknown}`));
  const [verb, ...names] = args.filter((arg) => !arg.startsWith('-'));
  const changes = ['start', 'stop', 'restart', 'enable', 'disable', 'daemon-reload', 'reboot', 'poweroff'];
  if (!verb || ![...changes, 'status', 'is-active', 'is-enabled'].includes(verb)) return no(notSimulated(`systemctl ${verb ?? ''}`.trim()));
  if (changes.includes(verb) && !sudo) return no('Access denied. Lệnh này cần sudo.');
  if (verb === 'reboot' || verb === 'poweroff') return commands[verb](context, []);
  if (verb === 'daemon-reload') { state.system!.fstabEdited = false; return ok(); }
  if (names.length !== 1) return no(`Cách dùng: ${sudo ? 'sudo ' : ''}systemctl ${verb} <dịch vụ>`);
  const { service } = state.system!;
  if (names[0].replace(/\.service$/, '') !== UNIT || !service.installed) return no(`Unit ${names[0].replace(/\.service$/, '')}.service could not be found.`);
  const start = () => (startService(state) ? '' : `Job for ${UNIT}.service failed because the control process exited with error code.\nSee "systemctl status ${UNIT}.service" and "journalctl -xeu ${UNIT}.service" for details.`);
  switch (verb) {
    case 'status': return ok(serviceStatus(state));
    case 'is-active': return ok(service.status);
    case 'is-enabled': return ok(service.enabled ? 'enabled' : 'disabled');
    case 'start': return ok(service.status === 'active' ? '' : start());
    case 'restart': stopService(state); return ok(start());
    case 'stop': stopService(state); return ok();
    default: {
      const enable = verb === 'enable';
      const link = `/etc/systemd/system/multi-user.target.wants/${UNIT}.service`;
      const lines: string[] = [];
      if (service.enabled !== enable) {
        service.enabled = enable;
        configurationChanged(state.system!);
        lines.push(enable ? `Created symlink ${link} → /usr/lib/systemd/system/${UNIT}.service.` : `Removed "${link}".`);
      }
      if (now && enable && service.status !== 'active') lines.push(start());
      if (now && !enable) stopService(state);
      return ok(lines.filter(Boolean).join('\n'));
    }
  }
};

const dnf: Command = ({ state, sudo }, args) => {
  const yes = args.includes('-y');
  const [verb, ...packages] = args.filter((arg) => arg !== '-y');
  if (verb !== 'install' || packages.length !== 1 || packages[0].startsWith('-')) return no('Trong bài này dnf chỉ có: sudo dnf install [-y] nebula-backup');
  if (!sudo) return no('Error: This command has to be run with superuser privileges (under the root user on most systems).');
  const { network, version, service } = state.system!;
  if (service.installed && packages[0] === UNIT) return ok('Package nebula-backup-3.2-1.x86_64 is already installed.\nDependencies resolved.\nNothing to do.\nComplete!');
  state.minutes += 1;
  if (network.dns !== backupRecord.dns) return ok("Errors during downloading metadata for repository 'nebula':\n  - Curl error (6): Couldn't resolve host name [Could not resolve host: mirror.nebula.lan]\nError: Failed to download metadata for repo 'nebula'");
  if (packages[0] !== UNIT || version !== '12.4') return ok(`No match for argument: ${packages[0]}\nError: Unable to find a match: ${packages[0]}`);
  installPackage(state);
  return ok(`Installing: nebula-backup x86_64 3.2-1 (nebula)\n${yes ? '' : 'Is this ok [y/N]: y\n'}Installed:\n  nebula-backup-3.2-1.x86_64\n\nComplete!`);
};

const ping: Command = ({ state }, args) => {
  const target = args.at(-1);
  if (!target || target.startsWith('-') || (args.length !== 1 && !(args.length === 3 && args[0] === '-c'))) return no('Cách dùng: ping <ip|tên>');
  const { network } = state.system!;
  if (!isIpv4(target) && target !== network.hostname && network.dns !== backupRecord.dns) return ok(`ping: ${target}: Temporary failure in name resolution`);
  const extra: Record<string, string> = { [network.hostname]: network.ip, 'mirror.nebula.lan': '10.20.10.20', '10.20.10.20': '10.20.10.20', [backupRecord.dns]: backupRecord.dns, [LAPTOP_IP]: LAPTOP_IP };
  const host = lookUpHost(state, target);
  const ip = extra[target] ?? (host.kind === 'address' ? host.ip : null);
  if (!ip) return ok(`ping: ${target}: Name or service not known`);
  const replies = extra[target] || (host.kind === 'address' && answers(state, host)) ? 3 : 0;
  return ok([`PING ${target} (${ip}) 56(84) bytes of data.`, ...Array.from({ length: replies }, (_, index) => `64 bytes from ${ip}: icmp_seq=${index + 1} ttl=64 time=0.4 ms`), `3 packets transmitted, ${replies} received, ${replies ? 0 : 100}% packet loss`].join('\n'));
};

function networkOf(ip: string, prefix: number): string {
  return ip.split('.').map((part, index) => {
    const bits = Math.min(8, Math.max(0, prefix - index * 8));
    return Number(part) - (Number(part) % 2 ** (8 - bits));
  }).join('.');
}

const ipCommand: Command = ({ state }, args) => {
  const { ip, prefix, gateway, nic } = state.system!.network;
  const other = nic === 'eno1' ? 'eno2' : 'eno1';
  if (/^(a|addr|address)$/.test(args[0] ?? '') && (args.length === 1 || args[1] === 'show')) {
    return ok(`1: lo: <LOOPBACK,UP,LOWER_UP> state UNKNOWN\n    inet 127.0.0.1/8\n2: ${nic}: <BROADCAST,MULTICAST,UP,LOWER_UP> state UP\n    inet ${ip}/${prefix}\n3: ${other}: <NO-CARRIER,BROADCAST,MULTICAST,UP> state DOWN`);
  }
  if (/^(r|route)$/.test(args[0] ?? '') && args.length === 1) return ok(`default via ${gateway} dev ${nic}\n${networkOf(ip, prefix)}/${prefix} dev ${nic} scope link src ${ip}`);
  return no(notSimulated(`ip ${args.join(' ')}`.trim()));
};

const hostnamectl: Command = ({ state, sudo }, args) => {
  const system = state.system!;
  if (!args.length || args[0] === 'status') return ok(` Static hostname: ${system.network.hostname}\nOperating System: Nebula Linux ${system.version}\n    Architecture: x86-64`);
  if (!['set-hostname', 'hostname'].includes(args[0]) || args.length !== 2) return no(notSimulated(`hostnamectl ${args.join(' ')}`));
  if (!sudo) return no('Could not set static hostname: Access denied');
  if (!isHostname(args[1])) return no(`Could not set static hostname: Invalid static hostname '${args[1]}'`);
  applyNetwork(state, { ...system.network, hostname: args[1] });
  return ok();
};

function leave(state: State): void {
  state.system!.editor = null;
  state.session = { kind: 'laptop' };
}

const commands: Record<string, Command> = {
  help: () => ok(HELP),
  '?': () => ok(HELP),
  clear: () => ok(),
  pwd: ({ state }) => ok(resolvePath(state, '.')),
  cd, ls, cat, less: cat, more: cat, mkdir, cp, mv, rm, nano, vi: nano, vim: nano, mount, umount, systemctl, dnf, ping, ip: ipCommand, hostnamectl,
  echo: (_context, args) => ok(echoText(args)),
  date: ({ state }) => ok(dateLine(state)),
  hostname: ({ state }, args) => (args.length ? no('Đổi tên máy bằng: sudo hostnamectl set-hostname <tên>') : ok(state.system!.network.hostname)),
  whoami: ({ sudo }) => ok(sudo ? 'root' : 'admin'),
  lsblk: ({ state }, args) => {
    const { flags, rest, refusal } = readFlags('lsblk', args, 'f');
    return refusal ?? (rest.length ? no('Cách dùng: lsblk [-f]') : ok(lsblk(state, flags.includes('f'))));
  },
  blkid: ({ state }, args) => (args.length ? no('Cách dùng: blkid') : ok(blkid(state))),
  df: ({ state }, args) => {
    const { rest, refusal } = readFlags('df', args, 'h');
    if (refusal) return refusal;
    if (rest.length > 1) return no('Cách dùng: df -h [thư mục]');
    const path = rest.length ? resolvePath(state, rest[0]) : null;
    return path && !entryAt(state, path) ? no(`df: ${rest[0]}: No such file or directory`) : ok(df(state, path));
  },
  findmnt: ({ state }, args) => {
    if (args.length > 1 || args[0]?.startsWith('-')) return no('Cách dùng: findmnt [thư mục]');
    return ok(findmnt(state, args.length ? resolvePath(state, args[0]) : null));
  },
  'mkfs.xfs': erase('mkfs.xfs'), 'mkfs.ext4': erase('mkfs.ext4'), wipefs: erase('wipefs'),
  journalctl: ({ state }, args) => {
    const text = args.join(' ').replace('--no-pager', '').trim();
    if (!/^(-[xe]*u)\s*nebula-backup(\.service)?$/.test(text)) return no('Trong bài này journalctl chỉ có: journalctl -u nebula-backup');
    return ok(state.system!.journal.join('\n') || '-- No entries --');
  },
  'nebula-backup': ({ state, sudo }, args) => (state.system!.service.installed ? backupCommand(state, args, sudo) : no('-bash: nebula-backup: command not found')),
  exit: ({ state }) => { leave(state); return ok('logout\nConnection to srv-backup01 closed.'); },
  reboot: ({ state, sudo }, args) => {
    if (args.length) return no(notSimulated(`reboot ${args.join(' ')}`));
    if (!sudo) return no('Access denied. Lệnh này cần sudo.');
    leave(state);
    boot(state);
    return ok('The system will reboot now!\nConnection to srv-backup01 closed by remote host.');
  },
  poweroff: ({ state, sudo }, args) => {
    if (args.length) return no(notSimulated(`poweroff ${args.join(' ')}`));
    if (!sudo) return no('Access denied. Lệnh này cần sudo.');
    leave(state);
    state.screen = 'off';
    return ok('The system will power off now!\nConnection to srv-backup01 closed by remote host.');
  },
  shutdown: (context, args) => {
    const text = args.join(' ');
    if (text === '-r now') return commands.reboot(context, []);
    return ['-h now', '-P now', 'now'].includes(text) ? commands.poweroff(context, []) : no('Trong bài này: sudo shutdown -h now hoặc sudo shutdown -r now');
  },
};
commands.logout = commands.exit;

function runSimple(state: State, line: string): CommandOutcome {
  const parsed = splitWords(line);
  if (!parsed) return no(UNCLOSED_QUOTE);
  if (!parsed.length) return ok();
  const sudo = parsed[0] === 'sudo';
  const [name, ...args] = sudo ? parsed.slice(1) : parsed;
  if (sudo && (!name || name.startsWith('-') || ['su', 'bash', 'sh'].includes(name))) return no('Bài này không mở shell của root. Gõ sudo trước từng lệnh.');
  if (sudo && name === 'cd') return no('sudo: cd: command not found');
  return Object.hasOwn(commands, name) ? commands[name]({ state, sudo }, args) : no(notSimulated(name));
}

const FILTERS: Record<string, (lines: string[], args: string[]) => string[] | null> = {
  grep: (lines, args) => {
    const { flags, rest, refusal } = readFlags('grep', args, 'ivEF');
    if (refusal || rest.length !== 1) return null;
    const wanted = flags.includes('i') ? rest[0].toLowerCase() : rest[0];
    let matches = (line: string) => line.includes(wanted);
    if (flags.includes('E')) {
      try { const pattern = new RegExp(wanted); matches = (line) => pattern.test(line); } catch { return null; }
    }
    return lines.filter((line) => matches(flags.includes('i') ? line.toLowerCase() : line) !== flags.includes('v'));
  },
  head: (lines, args) => { const count = lineCount(args); return count === null ? null : lines.slice(0, count); },
  tail: (lines, args) => { const count = lineCount(args); return count === null ? null : count ? lines.slice(-count) : []; },
};

function lineCount(args: string[]): number | null {
  if (!args.length) return 10;
  const text = args.length === 2 && args[0] === '-n' ? args[1] : args.length === 1 ? args[0].replace(/^-n?/, '') : '';
  return /^\d+$/.test(text) ? Number(text) : null;
}

/** `head -n 5 file` is the same as `cat file | head -n 5`. */
function filterFile(state: State, line: string): CommandOutcome | null {
  const [name, ...args] = splitWords(line.replace(/^\s*sudo\s+/, '')) ?? [];
  if (!Object.hasOwn(FILTERS, name ?? '')) return null;
  const file = args.pop();
  if (!file) return no(`Cách dùng: ${name} <file>, hoặc <lệnh> | ${name}`);
  const text = cat({ state, sudo: false }, [file]);
  const lines = text.ok ? FILTERS[name](text.output.split('\n'), args) : null;
  return text.ok ? (lines ? ok(lines.join('\n')) : no(notSimulated(line.trim()))) : { ...text, output: text.output.replace(/^cat:/, `${name}:`) };
}

/** Runs one line typed in the SSH session. */
export function serverCommand(state: State, line: string): CommandOutcome {
  const bare = unquotedPart(line);
  if (bare === null) return no(UNCLOSED_QUOTE);
  if (/[;&<`]|\$\(|\|\|/.test(bare)) return no('Bài này nhận từng lệnh một: bỏ &&, ;, <, $( ) và gõ lệnh sau ở dòng sau.');
  if (bare.includes('>')) {
    const target = line.slice(bare.lastIndexOf('>') + 1).trim();
    // The shell of admin opens the file before sudo starts, so sudo in front of the command does not help.
    if (!target || userOwns(state, resolvePath(state, target))) return no('Bài này không mô phỏng dấu > và >>. Dùng nano, hoặc echo … | sudo tee -a <file>.');
    return no(`-bash: ${target}: Permission denied`);
  }
  const [first, ...rest] = splitPipes(line, bare);
  if (rest.some((part) => !part.trim()) || (rest.length && !first.trim())) return no("-bash: syntax error near unexpected token `|'");
  let result = filterFile(state, first) ?? runSimple(state, first);
  for (const part of rest) {
    if (!result.ok) return result;
    const parsed = splitWords(part)!;
    const sudo = parsed[0] === 'sudo';
    const [name, ...args] = sudo ? parsed.slice(1) : parsed;
    if (name === 'tee' && /^\s*(sudo\s+)?echo(\s|$)/.test(first)) result = tee({ state, sudo }, args, result.output);
    else {
      const lines = Object.hasOwn(FILTERS, name ?? '') ? FILTERS[name](result.output ? result.output.split('\n') : [], args) : null;
      if (!lines) return no(notSimulated(`| ${part.trim()}`));
      result = { ok: true, output: lines.join('\n') };
    }
  }
  return result;
}

/** Text of a file for the editor, or null when it cannot be opened from there. */
export function readFile(state: State, via: 'ssh' | 'console', path: string): string | null {
  if (!state.system) return null;
  if (via === 'console') return state.screen === 'emergency' && path === FSTAB ? fstabText(state) : null;
  if (state.session.kind !== 'server') return null;
  const entry = entryAt(state, resolvePath(state, path));
  return entry?.kind === 'file' && !entry.content.includes('\0') ? entry.content : null;
}

export function saveFile(state: State, via: 'ssh' | 'console', path: string, content: string): CommandOutcome {
  if (via === 'console') {
    if (state.screen !== 'emergency' || path !== FSTAB) return no('Từ console chỉ sửa được /etc/fstab khi máy đang ở emergency mode.');
    const problem = writeText(state, FSTAB, content);
    return problem ? no(`${FSTAB}: ${problem}`) : ok(`Đã lưu ${FSTAB}.`);
  }
  if (state.session.kind !== 'server') return no('Phiên SSH đã đóng nên không lưu được.');
  const { editor } = state.system!;
  const target = resolvePath(state, path);
  if (editor?.path !== target) return no(`Mở file bằng nano trước khi lưu: sudo nano ${path}`);
  if (!editor.canWrite) return no(`${path}: Permission denied`);
  const problem = writeText(state, target, content);
  return problem ? no(`${path}: ${problem}`) : ok(`Đã lưu ${target}.`);
}
