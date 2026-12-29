import { bmcReachable, serverByBmcIp } from './bmc';
import { dmidecode, free, LAPTOP_HELP, lbStatus, ping, SERVER_HELP, uptime } from './linux-output';
import { done, refuse, type Outcome } from './outcome';
import { advance, changeService } from './pool';
import { startServer, stopServer } from './power';
import { serverIds, serverRecords } from './scenario';
import type { ServerId, State } from './types';

type Command = (state: State, args: string[]) => Outcome;

const LOGIN = 'Last login: Tue Dec 15 17:20:08 2026 from 10.20.30.10';
/** Real commands that this lesson leaves out, as opposed to typing mistakes. */
const realCommands = ['ls', 'cat', 'cd', 'pwd', 'vi', 'vim', 'nano', 'less', 'tail', 'journalctl', 'systemctl', 'service', 'top', 'htop', 'ps', 'ip', 'dmesg', 'lshw', 'lscpu', 'lspci', 'ipmitool', 'ping', 'curl', 'sudo', 'su', 'grep', 'echo', 'date', 'who', 'w', 'df', 'mount'];

const print = (output: string): Outcome => done('Đã chạy lệnh, xem kết quả trong Terminal.', output);
const notSimulated = (name: string): Outcome => refuse(`${name}: chưa được mô phỏng. Gõ help để xem các lệnh có trong bài.`);

function findServer(target: string): ServerId | undefined {
  const wanted = target.toLowerCase();
  return serverIds.find((id) => serverRecords[id].hostname === wanted || serverRecords[id].ip === wanted);
}

const whole = (text: string | undefined, max: number): number | null => (text && /^\d{1,3}$/.test(text) && Number(text) >= 1 && Number(text) <= max ? Number(text) : null);

const wait: Command = (state, args) => {
  const minutes = args.length === 1 ? whole(args[0], 60) : null;
  if (!minutes) return refuse('Cách dùng: wait <phút>, số nguyên từ 1 đến 60.');
  advance(state, minutes);
  return done(`Đã chờ ${minutes} phút.`, '');
};

const laptop: Record<string, Command> = {
  help: () => print(LAPTOP_HELP),
  clear: () => done('Đã xóa màn hình.', ''),
  wait,
  lb(state, [verb, target, ...rest]) {
    if (verb === 'status' && !target) return print(lbStatus(state));
    if ((verb !== 'drain' && verb !== 'enable') || !target || rest.length) return refuse('Cách dùng: lb status | lb drain <máy> | lb enable <máy>');
    const id = findServer(target);
    if (!id) return refuse(`lb: không có máy ${target} trong cụm web-noi-bo.`);
    const server = state.servers[id];
    const { hostname } = serverRecords[id];
    const inPool = verb === 'enable';
    if (server.inPool === inPool) return refuse(`${hostname} ${inPool ? 'đang ở trong cụm rồi.' : 'đã ở ngoài cụm rồi.'}`);
    changeService(state, () => { server.inPool = inPool; });
    const message = inPool
      ? `${hostname}: đã vào cụm.${server.power === 'running' ? '' : ' Máy chưa chạy nên chưa nhận phiên.'}`
      : `${hostname}: không nhận phiên mới, còn ${server.sessions} phiên.`;
    return done(message);
  },
  ssh(state, args) {
    const [, user = 'admin', target] = /^(?:([^@]+)@)?([^@]+)$/.exec(args[0] ?? '') ?? [];
    if (args.length !== 1 || !target) return refuse('Cách dùng: ssh <máy>');
    if (serverByBmcIp(target)) return refuse(`ssh: connect to host ${target} port 22: Connection refused`);
    const id = findServer(target);
    if (!id) return refuse(`ssh: Could not resolve hostname ${target}: Name or service not known`);
    if (state.servers[id].power !== 'running') return refuse(`ssh: connect to host ${target} port 22: No route to host`);
    if (user !== 'admin') return refuse(`${user}@${target}: Permission denied (publickey).`);
    state.shell = id;
    return done(`Đã đăng nhập ${serverRecords[id].hostname}.`, LOGIN);
  },
  ping(state, args) {
    const count = args[0] === '-c' ? whole(args[1], 10) : 4;
    const [target, ...rest] = args[0] === '-c' ? args.slice(2) : args;
    if (!count || !target || rest.length || target.startsWith('-')) return refuse('Cách dùng: ping [-c n] <máy hoặc IP>, n từ 1 đến 10.');
    const id = findServer(target);
    const bmc = serverByBmcIp(target);
    if (!id && !/^\d{1,3}(\.\d{1,3}){3}$/.test(target)) return refuse(`ping: ${target}: Name or service not known`);
    const answers = id ? state.servers[id].power === 'running' : Boolean(bmc && bmcReachable(state, bmc));
    return print(ping(target, id ? serverRecords[id].ip : target, count, answers));
  },
};

const closed = (id: ServerId): string => `Connection to ${serverRecords[id].hostname} closed by remote host.\nConnection to ${serverRecords[id].hostname} closed.`;

function powerOff(state: State, id: ServerId): Outcome {
  stopServer(state, id, 'soft');
  advance(state, 1);
  return done(`${serverRecords[id].name} đã tắt.`, closed(id));
}

function reboot(state: State, id: ServerId): Outcome {
  stopServer(state, id, 'soft');
  const running = startServer(state, id);
  return done(running ? `${serverRecords[id].name} đã khởi động lại xong.` : `${serverRecords[id].name} dừng ở bước kiểm tra, hệ điều hành chưa chạy.`, closed(id));
}

const powerCommands = new Map([
  ['shutdown -h now', powerOff], ['shutdown now', powerOff], ['poweroff', powerOff], ['systemctl poweroff', powerOff],
  ['shutdown -r now', reboot], ['reboot', reboot], ['systemctl reboot', reboot],
]);

/** The commands of a server shell. */
function serverCommands(id: ServerId): Record<string, Command> {
  const sawMemory = (state: State) => { if (id === 'app05') state.facts.memoryChecked = true; };
  return {
    help: () => print(SERVER_HELP),
    clear: laptop.clear,
    wait,
    hostname: () => print(serverRecords[id].hostname),
    uptime: (state) => print(uptime(state, id)),
    free(state, args) {
      if (args.length > 1 || (args[0] && args[0] !== '-h')) return refuse('free: trong bài chỉ có free và free -h.');
      sawMemory(state);
      return print(free(state, id, args[0] === '-h'));
    },
    dmidecode: () => refuse("/sys/firmware/dmi/tables/smbios_entry_point: Permission denied\nCan't read memory from /dev/mem"),
    exit(state) {
      state.shell = 'laptop';
      return done('Đã về laptop.', `logout\nConnection to ${serverRecords[id].hostname} closed.`);
    },
    ssh: () => refuse('Bạn đang ở trên server. Gõ exit để về laptop rồi ssh sang máy khác.'),
    sudo(state, args) {
      const line = args.join(' ');
      const power = powerCommands.get(line);
      if (power) return power(state, id);
      if (args[0] !== 'dmidecode') return notSimulated(args[0] ?? 'sudo');
      if (line !== 'dmidecode -t memory' && line !== 'dmidecode -t 17') return refuse('dmidecode: trong bài chỉ có sudo dmidecode -t memory.');
      sawMemory(state);
      if (id === 'app05') state.facts.readSlots = true;
      return print(dmidecode(state, id));
    },
  };
}

/** Splits off one `| grep [-i] [-E] pattern`. The pattern is plain text, `|` or `\|` separates alternatives. */
function splitGrep(line: string): { command: string; filter: ((output: string) => string) | null } {
  const match = /^([^|]*)\|\s*grep((?:\s+-[iE]+)*)\s+(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/.exec(line);
  if (!match) return { command: line, filter: null };
  const ignoreCase = match[2].includes('i');
  const fold = (text: string) => (ignoreCase ? text.toLowerCase() : text);
  const wanted = (match[3] ?? match[4] ?? match[5]).split(/\\?\|/).filter(Boolean).map(fold);
  return { command: match[1], filter: (output) => output.split('\n').filter((text) => wanted.some((part) => fold(text).includes(part))).join('\n') };
}

export function runLine(state: State, line: string): Outcome {
  const { command, filter } = splitGrep(line);
  if (command.includes('|')) return refuse('Trong bài chỉ dùng được một lần | grep "mẫu" ở cuối lệnh.');
  const [name, ...args] = command.trim().split(/\s+/);
  if (!name) return done('Terminal đang chờ lệnh.', '');
  const { shell } = state;
  const table = shell === 'laptop' ? laptop : serverCommands(shell);
  if (!Object.hasOwn(table, name)) return unknown(state, name, args);
  const outcome = table[name](state, args);
  return outcome.ok && filter ? { ...outcome, output: filter(outcome.output ?? outcome.message) } : outcome;
}

function unknown({ shell }: State, name: string, args: string[]): Outcome {
  const line = [name, ...args].join(' ');
  if (shell !== 'laptop' && powerCommands.has(line)) return refuse(`Failed to ${powerCommands.get(line) === reboot ? 'reboot' : 'power off'} system via logind: Interactive authentication required.`);
  if (shell === 'laptop' && (['free', 'uptime', 'hostname', 'dmidecode', 'exit'].includes(name) || line.startsWith('sudo ') )) return refuse(`${name}: trong bài lệnh này chạy trên server. Bạn đang ở laptop, dùng ssh <máy> để vào server.`);
  return realCommands.includes(name) || ['shutdown', 'reboot', 'poweroff'].includes(name) ? notSimulated(name) : refuse(`-bash: ${name}: command not found`);
}
