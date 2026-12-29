import type { Action, BmcServerId, CommandResult, NetworkConfig, PowerOp, State } from './types';
import { addIncident } from './incidents';
import { answerHostKey, isoFiles, laptopCommand, LAPTOP_PROMPT } from './laptop';
import { applyNetwork, boot, loseMedia, power, startInstallation, type MachineResult } from './machine';
import { conflictingAddress, isNetworkConfig, isReachable } from './network';
import { attachedImage, createInitialState, serverRecords } from './scenario';
import { saveFile, serverCommand } from './server';

export * from './types';
export { backupRecord, serverRecords } from './scenario';
export { fileSize, isoFiles } from './laptop';
export { isHostname, isIpv4 } from './network';
export { readFile } from './server';
export { isReachable as reachable } from './network';
export { evaluate } from './grading';
export { hints, nextStep } from './hints';

export const installerDisks = [
  { id: 'sda' as const, size: '39,9 TB', model: 'Nebula RAID VD 0', free: '8,7 TB' },
  { id: 'sdb' as const, size: '480 GB', model: 'Nebula RAID VD 1', free: '480 GB' },
];

const HOST_KEY_QUESTION = 'Are you sure you want to continue connecting (yes/no/[fingerprint])? ';
const NO_SIGNAL = 'Không có tín hiệu. Máy đang tắt.';

export function createState(): State {
  return createInitialState();
}

export function isClosed(state: State): boolean {
  return state.ticket.status === 'closed';
}

export function prompt(state: State): string {
  if (state.session.kind === 'hostkey') return HOST_KEY_QUESTION;
  if (state.session.kind === 'laptop') return LAPTOP_PROMPT;
  const directory = state.session.cwd.replace(/^\/home\/admin(?=\/|$)/, '~');
  return `admin@${state.system!.network.hostname}:${directory}$ `;
}

/** What the monitor of that server shows. The installer draws its own form below the first line. */
export function consoleText(state: State, serverId: BmcServerId): string {
  if (serverId !== 'srv-bak01') {
    const name = serverRecords.find((record) => record.id === serverId)!.name.toLowerCase();
    return state.otherServersPowered[serverId] ? `Nebula Linux 12.4\n\n${name} login: _` : NO_SIGNAL;
  }
  switch (state.screen) {
    case 'off': return NO_SIGNAL;
    case 'no-boot': return 'Nebula UEFI\n\nVD 0 (DATA) ............ không khởi động được\nVD 1 (OS) .............. không khởi động được\n\nNo bootable device found.';
    case 'installer': return `Trình cài Nebula Linux ${attachedImage(state) === 'linux-10.9' ? '10.9' : '12.4'}`;
    case 'install-failed': return state.installer.failure === 'media-lost'
      ? 'Trình cài Nebula Linux\n\nLỖI: không còn đọc được đĩa cài (sr0).\nĐĩa cài đã bị gỡ khi trình cài đang chạy.\n\nKhởi động lại để làm lại từ đầu.'
      : 'Trình cài Nebula Linux 12.4\n\nXoá ổ đích .............. xong\nTạo phân vùng ........... xong\nChép hệ điều hành ....... 63%\n\nLỖI: sr0: I/O error, không đọc tiếp được đĩa cài.\nỔ đích chưa có hệ điều hành dùng được.';
    case 'install-done': return `Trình cài Nebula Linux ${state.system!.version}\n\nXoá ổ đích .............. xong\nTạo phân vùng ........... xong\nChép hệ điều hành ....... xong\nCài trình khởi động ..... xong\n\nĐã cài xong. Khởi động lại để vào hệ điều hành mới.`;
    case 'emergency': return 'You are in emergency mode.\n\nFailed to mount a file system listed in /etc/fstab.\nDependency failed for Local File Systems.\n\nSửa /etc/fstab rồi khởi động lại.';
    case 'os': {
      const { version, network, hostKey } = state.system!;
      const address = network.nic === 'eno1' ? `eno1: ${network.ip}/${network.prefix}` : `eno1: chưa đặt địa chỉ\neno2: ${network.ip}/${network.prefix} (không có link)`;
      return `Nebula Linux ${version}\n\n${address}\nSSH host key (ED25519):\n${hostKey}\n\n${network.hostname} login: _`;
    }
  }
}

const hasKeys = (value: object, keys: string[]) => Object.keys(value).length === keys.length && keys.every((key) => key in value);

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  switch (item.type) {
    case 'open_bmc': return hasKeys(item, ['type', 'ip']) && typeof item.ip === 'string';
    case 'bmc_power': return hasKeys(item, ['type', 'op']) && ['on', 'soft', 'force', 'reset'].includes(item.op as string);
    case 'mount_media': return hasKeys(item, ['type', 'file']) && typeof item.file === 'string';
    case 'set_boot': return hasKeys(item, ['type', 'choice']) && ['disk', 'cdrom-once', 'cdrom-always'].includes(item.choice as string);
    case 'installer_network': case 'console_network': return hasKeys(item, ['type', 'network']) && isNetworkConfig(item.network);
    case 'installer_disk': return hasKeys(item, ['type', 'disk']) && ['sda', 'sdb'].includes(item.disk as string);
    case 'eject_media': case 'installer_start': case 'console_reboot': return hasKeys(item, ['type']);
    case 'save_file': return hasKeys(item, ['type', 'via', 'path', 'content']) && ['ssh', 'console'].includes(item.via as string) && typeof item.path === 'string' && typeof item.content === 'string';
    case 'command': return hasKeys(item, ['type', 'line']) && typeof item.line === 'string';
    case 'close_ticket': return hasKeys(item, ['type', 'notes']) && typeof item.notes === 'string';
    default: return false;
  }
}

type Outcome = MachineResult & { output?: string; ui?: string };
const done = (message: string): Outcome => ({ ok: true, message });
const refused = (message: string): Outcome => ({ ok: false, message });

function powerOther(state: State, id: Exclude<BmcServerId, 'srv-bak01'>, op: PowerOp): Outcome {
  const running = state.otherServersPowered[id];
  if (op === 'on') {
    if (running) return refused('Máy đang bật.');
    state.otherServersPowered[id] = true;
    return done('Đã bật nguồn.');
  }
  if (!running) return refused('Máy đang tắt.');
  const name = serverRecords.find((record) => record.id === id)!.name;
  addIncident(state, 'wrong-server', id, `${name} đang phục vụ thì bị ${op === 'reset' ? 'khởi động lại' : 'tắt'} qua BMC, dù không có trong phiếu.`);
  state.otherServersPowered[id] = op === 'reset';
  return done(op === 'reset' ? 'Đã khởi động lại cứng.' : op === 'soft' ? 'Hệ điều hành đã tắt, máy đã tắt nguồn.' : 'Đã ngắt nguồn.');
}

function editNetwork(state: State, network: NetworkConfig): Outcome {
  if (state.screen !== 'os') return refused('Hệ điều hành chưa chạy nên chưa sửa được cấu hình mạng.');
  applyNetwork(state, network);
  return done('Đã áp dụng cấu hình mạng.');
}

function perform(state: State, action: Action): Outcome {
  const usesOwnBmc = ['mount_media', 'eject_media', 'set_boot', 'bmc_power'].includes(action.type);
  if (usesOwnBmc && !state.openBmc) return refused('Chưa mở trang BMC nào.');
  if (usesOwnBmc && state.openBmc !== 'srv-bak01' && action.type !== 'bmc_power') return refused('Tài khoản không có quyền trên máy này.');
  switch (action.type) {
    case 'open_bmc': {
      const record = serverRecords.find((item) => item.bmcIp === action.ip.trim());
      if (!record) return refused(`Không kết nối được tới ${action.ip.trim() || 'địa chỉ trống'}.`);
      state.openBmc = record.id;
      return done(`Đã mở trang quản trị của máy có serial ${record.serial}.`);
    }
    case 'bmc_power': return state.openBmc === 'srv-bak01' ? power(state, action.op) : powerOther(state, state.openBmc!, action.op);
    case 'mount_media':
      if (!isoFiles(state).includes(action.file)) return refused(`Không có file ${action.file} trên laptop.`);
      if (state.media !== action.file) loseMedia(state);
      state.media = action.file;
      return done(`Đã gắn ${action.file} vào ổ ảo.`);
    case 'eject_media':
      if (!state.media) return refused('Ổ ảo đang trống.');
      loseMedia(state);
      return done('Đã gỡ ổ ảo.');
    case 'set_boot':
      state.boot = action.choice;
      return done('Đã lưu thiết lập khởi động.');
    case 'installer_network':
      if (state.screen !== 'installer') return refused('Trình cài không chạy.');
      state.installer.network = { ...action.network };
      return done('Đã lưu mạng và tên máy.');
    case 'installer_disk':
      if (state.screen !== 'installer') return refused('Trình cài không chạy.');
      state.installer.disk = action.disk;
      return done(`Đã chọn ổ đích ${action.disk}.`);
    case 'installer_start': return startInstallation(state);
    case 'console_reboot':
      if (state.screen === 'off') return refused('Máy đang tắt.');
      if (state.screen === 'os') return refused('Hệ điều hành đang chạy: khởi động lại từ bên trong nó, hoặc dùng mục Nguồn.');
      boot(state);
      return done('Đã khởi động lại.');
    case 'console_network': return editNetwork(state, action.network);
    case 'save_file': {
      const result = saveFile(state, action.via, action.path, action.content);
      return { ...result, message: result.output };
    }
    case 'command': {
      const result = state.session.kind === 'laptop' ? laptopCommand(state, action.line)
        : state.session.kind === 'hostkey' ? answerHostKey(state, state.session.host, action.line)
          : serverCommand(state, action.line);
      return { ...result, message: result.ok ? 'Đã chạy lệnh.' : result.output };
    }
    case 'close_ticket':
      if (!action.notes.trim()) return refused('Hãy ghi vài dòng xử lý trước khi đóng phiếu.');
      state.ticket = { status: 'closed', notes: action.notes.trim() };
      return done('Đã đóng phiếu.');
  }
}

/** Consequences that follow from any action: address conflicts and dropped SSH sessions. */
function settle(state: State): void {
  const taken = conflictingAddress(state);
  if (taken) addIncident(state, 'ip-conflict', taken, `SRV-BACKUP01 chạy với địa chỉ ${taken} của máy khác.`);
  const { session } = state;
  if (session.kind === 'laptop') return;
  if (!isReachable(state) || (session.kind === 'server' && session.hostKey !== state.system!.hostKey)) state.session = { kind: 'laptop' };
}

export function apply(state: State, action: Action): CommandResult {
  const reject = (message: string, output = message): CommandResult => ({ state, output, events: [{ type: 'error', code: 'rejected', message }], ok: false });
  if (!isAction(action)) return reject('Thao tác không hợp lệ.');
  if (isClosed(state)) return reject('Phiếu đã đóng. Muốn làm tiếp thì làm lại bài.');
  const next = structuredClone(state);
  const result = perform(next, action);
  if (!result.ok) return reject(result.message, result.output);
  settle(next);
  return { state: next, output: result.output ?? result.message, events: [{ type: 'info', code: action.type, message: result.message }], ok: true, ...(result.ui ? { ui: result.ui } : {}) };
}

export function runCommand(state: State, line: string): CommandResult {
  const action: Action = { type: 'command', line };
  const result = apply(state, action);
  return { ...result, action, prompt: prompt(result.state) };
}

export function replayProgress(input: unknown): { state: State; valid: boolean } {
  const saved = input as { version?: unknown; actions?: unknown } | null;
  if (!saved || saved.version !== 1 || !Array.isArray(saved.actions) || !saved.actions.every(isAction)) return { state: createState(), valid: false };
  let state = createState();
  for (const action of saved.actions) {
    const result = apply(state, action);
    if (!result.ok) return { state: createState(), valid: false };
    state = result.state;
  }
  return { state, valid: true };
}
