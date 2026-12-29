import type { NetworkConfig, PowerOp, State, VolumeId } from './types';
import { addIncident } from './incidents';
import { attachedImage, createDataVolume } from './scenario';
import { installSystem, startSystem } from './system';

export interface MachineResult { ok: boolean; message: string }

const done = (message: string): MachineResult => ({ ok: true, message });
const refused = (message: string): MachineResult => ({ ok: false, message });

/** Boots SRV-BACKUP01: the virtual CD when chosen and present, otherwise the disk. */
export function boot(state: State): void {
  state.minutes += 3;
  const useCd = state.boot !== 'disk';
  if (state.boot === 'cdrom-once') state.boot = 'disk';
  if (useCd && attachedImage(state)) {
    state.screen = 'installer';
    state.installer = { network: null, disk: null, failure: null };
  } else if (state.system) startSystem(state);
  else state.screen = 'no-boot';
}

export function power(state: State, op: PowerOp): MachineResult {
  if (op === 'on') {
    if (state.screen !== 'off') return refused('Máy đang bật.');
    boot(state);
    return done('Đã bật nguồn.');
  }
  if (state.screen === 'off') return refused('Máy đang tắt.');
  if (op === 'soft') {
    if (state.screen !== 'os') return refused('Máy không phản hồi lệnh tắt mềm: chưa có hệ điều hành nào đang chạy.');
    state.screen = 'off';
    return done('Hệ điều hành đã tắt, máy đã tắt nguồn.');
  }
  if (state.screen === 'os') addIncident(state, 'dirty-shutdown', 'srv-bak01', `SRV-BACKUP01 bị ${op === 'force' ? 'ngắt nguồn' : 'khởi động lại cứng'} khi hệ điều hành đang chạy.`);
  if (op === 'force') {
    state.screen = 'off';
    return done('Đã ngắt nguồn.');
  }
  boot(state);
  return done('Đã khởi động lại cứng.');
}

export function loseMedia(state: State): void {
  state.media = null;
  if (state.screen !== 'installer') return;
  state.screen = 'install-failed';
  state.installer.failure = 'media-lost';
}

/** Erases a volume. The array of DATA stays, but without a file system. */
export function wipeVolume(state: State, volume: VolumeId, reason: string): void {
  delete state.systems[volume];
  if (state.system?.volume === volume) state.system = Object.values(state.systems)[0] ?? null;
  if (volume !== 'data') return;
  if (state.data.repositories['/repo']?.oldSnapshots) addIncident(state, 'data-destroyed', 'data', reason);
  state.data = { ...createDataVolume(), filesystem: null, uuid: null, label: null, files: {}, repositories: {} };
}

export function startInstallation(state: State): MachineResult {
  const { network, disk } = state.installer;
  const image = attachedImage(state);
  if (state.screen !== 'installer' || !image) return refused('Trình cài không chạy.');
  if (!network || !disk) return refused(`Còn thiếu mục ${[!network && 'Mạng và tên máy', !disk && 'Ổ đích'].filter(Boolean).join(' và ')}.`);
  const volume = disk === 'sda' ? 'data' : 'os';
  state.minutes += 12;
  wipeVolume(state, volume, 'Mảng DATA bị xoá vì cài hệ điều hành lên VD 0. Mất toàn bộ bản backup cũ.');
  if (image === 'linux-12.4-partial') {
    state.screen = 'install-failed';
    state.installer.failure = 'read-error';
    return done('Cài đặt dừng ở 63%: lỗi đọc đĩa cài.');
  }
  installSystem(state, volume, image === 'linux-10.9' ? '10.9' : '12.4', network);
  state.screen = 'install-done';
  return done('Đã cài xong. Khởi động lại để vào hệ điều hành mới.');
}

export function applyNetwork(state: State, network: NetworkConfig): void {
  const system = state.system!;
  if (JSON.stringify(system.network) === JSON.stringify(network)) return;
  system.network = { ...network };
  system.files['/etc/hostname'] = `${network.hostname}\n`;
  system.files['/etc/resolv.conf'] = `nameserver ${network.dns}\n`;
  system.configChangedSinceBoot = true;
  system.checkedSinceBoot = false;
}
