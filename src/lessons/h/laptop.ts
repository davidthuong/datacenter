import type { LaptopFile, State } from './types';
import { loseMedia } from './machine';
import { answers, isReachable, lookUpHost } from './network';
import { CONTENT_HASHES, ISO_10, ISO_12, ISO_SIZE, OLD_ISO_SIZE, SHA256SUMS_CONTENT, backupRecord } from './scenario';
import type { CommandOutcome } from './server';
import { notSimulated, splitWords, UNCLOSED_QUOTE } from './shell-words';

export const LAPTOP_PROMPT = 'admin@laptop-hd07:~/iso$ ';
const KNOWN_HOSTS = '/home/admin/.ssh/known_hosts';

const HELP = `File trong ~/iso
  ls [-l|-lh|-la]                 danh sách file
  cat SHA256SUMS                  mã kiểm tra do nơi phát hành công bố
  sha256sum <file>                tính mã của một file
  sha256sum -c SHA256SUMS         đối chiếu mọi file với danh sách
  curl -O <url>                   tải về, ghi đè file cùng tên
  wget [-c] [-O <tên>] <url>      tải về; -c tải tiếp file còn dở
  rm <file>, mv <cũ> <mới>
Mạng
  ping <ip|tên>
  ssh [admin@]<ip|tên>            vào server
  ssh-keygen -F <ip|tên>          tìm khoá đã lưu của một máy
  ssh-keygen -R <ip|tên>          xoá khoá đã lưu của một máy
  cat ~/.ssh/known_hosts
Khác
  date, clear, help`;

const ok = (output = ''): CommandOutcome => ({ ok: true, output });
const no = (output: string): CommandOutcome => ({ ok: false, output });

export function isoFiles(state: State): string[] {
  return Object.keys(state.laptopFiles).filter((name) => /\.iso(\.\d+)?$/.test(name)).sort();
}

/** Simulated clock: 2026-12-28 09:00 plus the minutes that long jobs took. */
export function clock(state: State): { date: string; time: string } {
  const total = 9 * 60 + state.minutes;
  const two = (value: number) => String(value).padStart(2, '0');
  return { date: `2026-12-${28 + Math.floor(total / 1440)}`, time: `${two(Math.floor(total / 60) % 24)}:${two(total % 60)}` };
}

export function dateLine(state: State): string {
  const { date, time } = clock(state);
  const day = Number(date.slice(-2));
  return `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][(day - 28) % 7]} Dec ${day} ${time}:00 +07 2026`;
}

export function fileSize(bytes: number): string {
  return bytes < 1024 ? String(bytes) : `${(bytes / 1024 ** 3).toFixed(1)}G`;
}

function list(state: State, args: string[]): CommandOutcome {
  const flags = args.filter((arg) => arg.startsWith('-')).join('').replaceAll('-', '');
  if (/[^lah]/.test(flags)) return no(notSimulated(`ls -${flags.replace(/[lah]/g, '')}`));
  const names = args.filter((arg) => !arg.startsWith('-'));
  const missing = names.find((name) => !state.laptopFiles[name]);
  if (missing) return no(`ls: cannot access '${missing}': No such file or directory`);
  const shown = names.length ? names : Object.keys(state.laptopFiles).sort();
  if (!flags.includes('l')) return ok(shown.join('\n'));
  return ok(shown.map((name) => {
    const { sizeBytes } = state.laptopFiles[name];
    return `-rw-r--r-- 1 admin admin ${(flags.includes('h') ? fileSize(sizeBytes) : String(sizeBytes)).padStart(10)} ${name}`;
  }).join('\n'));
}

function knownLines(state: State): { hosts: string[]; line: string }[] {
  return Object.entries(state.knownHostKeys).map(([hosts, fingerprint]) => ({
    hosts: hosts.split(','),
    line: `${hosts} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${fingerprint.slice(7)}`,
  }));
}

function cat(state: State, args: string[]): CommandOutcome {
  if (args.length !== 1) return no('Cách dùng: cat <file>');
  if (/^(~|\/home\/admin)\/\.ssh\/known_hosts$/.test(args[0])) return ok(knownLines(state).map((entry) => entry.line).join('\n'));
  const file = state.laptopFiles[args[0]];
  if (!file) return no(`cat: ${args[0]}: No such file or directory`);
  return file.content === 'sha256sums' ? ok(SHA256SUMS_CONTENT.trimEnd()) : no('Đây là file ISO, không phải file chữ.');
}

function checksum(state: State, args: string[]): CommandOutcome {
  if (args[0] === '-c' || args[0] === '--check') {
    if (args.length !== 2) return no('Cách dùng: sha256sum -c SHA256SUMS');
    if (!state.laptopFiles[args[1]]) return no(`sha256sum: ${args[1]}: No such file or directory`);
    if (state.laptopFiles[args[1]].content !== 'sha256sums') return no(`sha256sum: ${args[1]}: no properly formatted checksum lines found`);
    let unread = 0;
    let wrong = 0;
    const lines = SHA256SUMS_CONTENT.trimEnd().split('\n').flatMap((entry) => {
      const [hash, name] = entry.split('  ');
      const file = state.laptopFiles[name];
      if (!file) { unread += 1; return [`sha256sum: ${name}: No such file or directory`, `${name}: FAILED open or read`]; }
      if (CONTENT_HASHES[file.content] === hash) return [`${name}: OK`];
      wrong += 1;
      return [`${name}: FAILED`];
    });
    if (unread) lines.push(`sha256sum: WARNING: ${unread} listed file could not be read`);
    if (wrong) lines.push(`sha256sum: WARNING: ${wrong} computed checksum did NOT match`);
    return ok(lines.join('\n'));
  }
  if (!args.length || args.some((arg) => arg.startsWith('-'))) return no('Cách dùng: sha256sum <file> hoặc sha256sum -c SHA256SUMS');
  const missing = args.find((name) => !state.laptopFiles[name]);
  if (missing) return no(`sha256sum: ${missing}: No such file or directory`);
  return ok(args.map((name) => `${CONTENT_HASHES[state.laptopFiles[name].content]}  ${name}`).join('\n'));
}

function remoteFile(url: string): { name: string; file: LaptopFile } | null {
  const name = url.startsWith(backupRecord.mirror) ? url.slice(backupRecord.mirror.length) : '';
  if (name === ISO_12) return { name, file: { content: 'linux-12.4', sizeBytes: ISO_SIZE } };
  if (name === ISO_10) return { name, file: { content: 'linux-10.9', sizeBytes: OLD_ISO_SIZE } };
  if (name === 'SHA256SUMS') return { name, file: { content: 'sha256sums', sizeBytes: SHA256SUMS_CONTENT.length } };
  return null;
}

function save(state: State, name: string, file: LaptopFile): void {
  state.laptopFiles[name] = file;
  state.minutes += 4;
}

function curl(state: State, args: string[]): CommandOutcome {
  const urls = args.filter((arg) => !arg.startsWith('-'));
  const flags = args.filter((arg) => arg.startsWith('-')).join('').replaceAll('-', '');
  if (/[^fLO]/.test(flags)) return no(notSimulated(`curl -${flags.replace(/[fLO]/g, '')}`));
  if (urls.length !== 1 || !flags.includes('O')) return no('Cách dùng: curl -O <url>');
  const remote = remoteFile(urls[0]);
  if (!remote) return no('curl: (22) The requested URL returned error: 404');
  save(state, remote.name, remote.file);
  return ok(`  % Total    % Received   Time\n100  ${fileSize(remote.file.sizeBytes)}  100  ${fileSize(remote.file.sizeBytes)}   0:04:00  đã lưu ${remote.name}`);
}

function wget(state: State, args: string[]): CommandOutcome {
  let resume = false;
  let saveAs: string | null = null;
  const urls: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '-c' || args[index] === '--continue') resume = true;
    else if (args[index] === '-O') { index += 1; saveAs = args[index] ?? ''; }
    else if (args[index].startsWith('-')) return no(notSimulated(`wget ${args[index]}`));
    else urls.push(args[index]);
  }
  if (urls.length !== 1 || saveAs === '') return no('Cách dùng: wget [-c] [-O <tên>] <url>');
  const remote = remoteFile(urls[0]);
  if (!remote) return no('HTTP request sent, awaiting response... 404 Not Found\nERROR 404: Not Found.');
  let name = saveAs ?? remote.name;
  const present = state.laptopFiles[name];
  if (resume && present) {
    // wget only compares lengths, so a different file of the same or a larger size is left alone.
    if (present.sizeBytes >= remote.file.sizeBytes) return ok('The file is already fully retrieved; nothing to do.');
    const missing = remote.file.sizeBytes - present.sizeBytes;
    save(state, name, remote.file);
    return ok(`206 Partial Content\nLength: ${remote.file.sizeBytes} (${fileSize(remote.file.sizeBytes)}), ${missing} (${fileSize(missing)}) remaining\nSaving to: '${name}'\n'${name}' saved [${remote.file.sizeBytes}/${remote.file.sizeBytes}]`);
  }
  if (present && saveAs === null) {
    let copy = 1;
    while (state.laptopFiles[`${name}.${copy}`]) copy += 1;
    name = `${name}.${copy}`;
  }
  save(state, name, remote.file);
  return ok(`200 OK\nLength: ${remote.file.sizeBytes} (${fileSize(remote.file.sizeBytes)})\nSaving to: '${name}'\n'${name}' saved [${remote.file.sizeBytes}/${remote.file.sizeBytes}]`);
}

function remove(state: State, args: string[]): CommandOutcome {
  const names = args.filter((arg) => arg !== '-f');
  if (!names.length || names.some((name) => name.startsWith('-'))) return no('Cách dùng: rm <file>');
  const missing = names.find((name) => !state.laptopFiles[name]);
  if (missing) return no(`rm: cannot remove '${missing}': No such file or directory`);
  for (const name of names) delete state.laptopFiles[name];
  return ok();
}

function move(state: State, args: string[]): CommandOutcome {
  if (args.length !== 2 || args.some((arg) => arg.startsWith('-') || arg.includes('/'))) return no('Cách dùng: mv <cũ> <mới>, trong thư mục ~/iso');
  const [from, to] = args;
  if (!state.laptopFiles[from]) return no(`mv: cannot stat '${from}': No such file or directory`);
  if (from === to) return no(`mv: '${from}' and '${to}' are the same file`);
  state.laptopFiles[to] = state.laptopFiles[from];
  delete state.laptopFiles[from];
  return ok();
}

function ping(state: State, args: string[]): CommandOutcome {
  if (args.length !== 1 || args[0].startsWith('-')) return no('Cách dùng: ping <ip|tên>');
  const host = lookUpHost(state, args[0]);
  if (host.kind === 'unknown-name') return ok(`ping: ${args[0]}: Name or service not known`);
  const replies = answers(state, host) ? [1, 2, 3].map((count) => `64 bytes from ${host.ip}: icmp_seq=${count} ttl=63 time=0.6 ms`) : [];
  return ok([`PING ${args[0]} (${host.ip}) 56(84) bytes of data.`, ...replies, `3 packets transmitted, ${replies.length} received, ${replies.length ? 0 : 100}% packet loss`].join('\n'));
}

function keygen(state: State, args: string[]): CommandOutcome {
  if (args.length !== 2 || !['-R', '-F'].includes(args[0])) return no('Trong bài này ssh-keygen chỉ có -F <ip|tên> và -R <ip|tên>.');
  const entries = knownLines(state);
  const index = entries.findIndex((entry) => entry.hosts.includes(args[1].toLowerCase()));
  if (index < 0) return ok(args[0] === '-R' ? `Host ${args[1]} not found in ${KNOWN_HOSTS}` : '');
  const found = `# Host ${args[1]} found: line ${index + 1}`;
  if (args[0] === '-F') return ok(`${found}\n${entries[index].line}`);
  delete state.knownHostKeys[entries[index].hosts.join(',')];
  return ok(`${found}\n${KNOWN_HOSTS} updated.\nOriginal contents retained as ${KNOWN_HOSTS}.old`);
}

function changedKeyWarning(fingerprint: string, host: string, line: number): string {
  return `@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@
@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @
@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@
IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!
Someone could be eavesdropping on you right now (man-in-the-middle attack)!
It is also possible that a host key has just been changed.
The fingerprint for the ED25519 key sent by the remote host is
${fingerprint}.
Please contact your system administrator.
Add correct host key in ${KNOWN_HOSTS} to get rid of this message.
Offending ED25519 key in ${KNOWN_HOSTS}:${line}
Host key for ${host} has changed and you have requested strict checking.
Host key verification failed.`;
}

function logIn(state: State): string {
  state.session = { kind: 'server', cwd: '/home/admin', hostKey: state.system!.hostKey };
  return `Nebula Linux ${state.system!.version}\nLast login: ${dateLine(state)} from 10.20.10.57`;
}

function ssh(state: State, args: string[]): CommandOutcome {
  if (args.length !== 1 || args[0].startsWith('-')) return no('Trong bài này ssh chỉ nhận dạng: ssh [admin@]<ip|tên>. Không có tuỳ chọn nào khác.');
  const [user, address] = args[0].includes('@') ? args[0].split('@') : ['admin', args[0]];
  if (user !== 'admin') return no('Trong bài này chỉ có tài khoản admin.');
  const name = address.toLowerCase();
  const host = lookUpHost(state, name);
  if (host.kind === 'unknown-name') return no(`ssh: Could not resolve hostname ${address}: Name or service not known`);
  if (host.owner !== 'backup' && host.owner !== 'nobody') return no('Bài này không cần SSH vào máy đó.');
  if (host.owner === 'nobody' || !isReachable(state)) return ok(`ssh: connect to host ${address} port 22: Connection timed out`);
  const fingerprint = state.system!.hostKey;
  const entries = Object.entries(state.knownHostKeys);
  const line = entries.findIndex(([hosts]) => hosts.split(',').includes(name));
  if (line < 0) {
    state.session = { kind: 'hostkey', host: name };
    return ok(`The authenticity of host '${name} (${host.ip})' can't be established.\nED25519 key fingerprint is ${fingerprint}.\nThis key is not known by any other names.`);
  }
  if (entries[line][1] !== fingerprint) return ok(changedKeyWarning(fingerprint, name, line + 1));
  return ok(logIn(state));
}

/** Answers the first-contact question. */
export function answerHostKey(state: State, host: string, line: string): CommandOutcome {
  const answer = line.trim();
  const fingerprint = state.system!.hostKey;
  if (answer.toLowerCase() === 'no') {
    state.session = { kind: 'laptop' };
    return ok('Host key verification failed.');
  }
  if (answer.toLowerCase() !== 'yes' && answer !== fingerprint) return ok("Please type 'yes', 'no' or the fingerprint.");
  state.knownHostKeys[host] = fingerprint;
  return ok(`Warning: Permanently added '${host}' (ED25519) to the list of known hosts.\n${logIn(state)}`);
}

export function laptopCommand(state: State, line: string): CommandOutcome {
  const words = splitWords(line);
  if (!words) return no(UNCLOSED_QUOTE);
  const [command, ...args] = words;
  const run = (): CommandOutcome => {
    switch (command) {
      case undefined: case 'clear': return ok();
      case 'help': case '?': return ok(HELP);
      case 'pwd': return ok('/home/admin/iso');
      case 'date': return ok(dateLine(state));
      case 'ls': return list(state, args);
      case 'cat': return cat(state, args);
      case 'sha256sum': return checksum(state, args);
      case 'curl': return curl(state, args);
      case 'wget': return wget(state, args);
      case 'rm': return remove(state, args);
      case 'mv': return move(state, args);
      case 'ping': return ping(state, args);
      case 'ssh': return ssh(state, args);
      case 'ssh-keygen': return keygen(state, args);
      case 'cd': return no('Bài này chỉ dùng thư mục ~/iso trên laptop.');
      case 'exit': return no('Đây là laptop của bạn, không có phiên nào để thoát.');
      default: return no(notSimulated(command));
    }
  };
  const result = run();
  if (state.media && !state.laptopFiles[state.media]) loseMedia(state);
  return result;
}
