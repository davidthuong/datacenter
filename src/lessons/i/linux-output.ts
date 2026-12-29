import { poolStatus } from './pool';
import { clock, LAPTOP_IP, serverIds, serverRecords, slotIds } from './scenario';
import type { ServerId, SlotId, SlotReport, State } from './types';

export const LAPTOP_HELP = `Lệnh trên laptop:
  lb status                 xem cụm web
  lb drain <máy>            rút máy khỏi cụm, chờ hết phiên
  lb enable <máy>           đưa máy vào cụm
  ssh <máy>                 đăng nhập server
  ping <máy hoặc IP>        kiểm tra mạng
  wait <phút>               chờ thời gian trôi
  clear                     xóa màn hình
<máy> là srv-app05 hoặc srv-app06. lb là công cụ hư cấu; ngoài đời là HAProxy, NGINX, F5…`;

export const SERVER_HELP = `Lệnh trên server:
  hostname, uptime, free -h
  sudo dmidecode -t memory  (lọc được bằng | grep -E "mẫu")
  sudo shutdown -h now      tắt máy
  sudo reboot               khởi động lại
  wait <phút>               chờ thời gian trôi
  exit                      về laptop`;

export function lbStatus(state: State): string {
  const rows = serverIds.map((id) => {
    const { sessions, power } = state.servers[id];
    return `${serverRecords[id].hostname.padEnd(12)}${poolStatus(state, id).padEnd(12)}${String(sessions).padStart(5)}  ${power === 'running' ? 'OK' : 'LỖI'}`;
  });
  return ['CỤM web-noi-bo', 'MÁY         TRẠNG THÁI  PHIÊN  KIỂM TRA', ...rows].join('\n');
}

export function ping(target: string, ip: string, count: number, answers: boolean): string {
  const lines = Array.from({ length: count }, (_, index) => (answers
    ? `64 bytes from ${ip}: icmp_seq=${index + 1} ttl=64 time=0.41 ms`
    : `From ${LAPTOP_IP} icmp_seq=${index + 1} Destination Host Unreachable`));
  const time = `time ${(count - 1) * 1001 + 1}ms`;
  return [
    `PING ${target} (${ip}) 56(84) bytes of data.`,
    ...lines,
    '',
    `--- ${target} ping statistics ---`,
    ...(answers
      ? [`${count} packets transmitted, ${count} received, 0% packet loss, ${time}`, 'rtt min/avg/max/mdev = 0.410/0.410/0.410/0.000 ms']
      : [`${count} packets transmitted, 0 received, +${count} errors, 100% packet loss, ${time}`]),
  ].join('\n');
}

export function uptime(state: State, id: ServerId): string {
  const up = state.minutes - state.servers[id].osSince;
  const days = Math.floor(up / 1440);
  const hours = Math.floor((up % 1440) / 60);
  const clockPart = hours ? `${String(hours).padStart(2)}:${String(up % 60).padStart(2, '0')}` : `${up % 60} min`;
  return ` ${clock(state.minutes).time}:00 up ${days ? `${days} days, ` : ''}${clockPart},  1 user,  load average: ${id === 'app05' ? '0.42, 0.38, 0.35' : '0.47, 0.44, 0.41'}`;
}

export function free(state: State, id: ServerId, human: boolean): string {
  const total = Math.floor(state.servers[id].memory.totalGb * 0.9825);
  const used = Math.floor(total * 0.14);
  const cache = Math.floor(total * 0.19);
  const gib = [total, used, total - used - cache, null, cache, total - used - 2];
  const memory = gib.map((value) => (value === null ? (human ? '1.1Gi' : '1153434') : human ? `${value}Gi` : String(value * 1048576)));
  const swap = human ? ['8.0Gi', '0B', '8.0Gi'] : ['8388604', '0', '8388604'];
  const row = (name: string, cells: string[]) => `${name}${cells[0].padStart(20 - name.length)}${cells.slice(1).map((cell) => cell.padStart(12)).join('')}`;
  return [row('', ['total', 'used', 'free', 'shared', 'buff/cache', 'available']), row('Mem:', memory), row('Swap:', swap)].join('\n');
}

function memoryDevice(slot: SlotId, index: number, { status, dimm }: SlotReport, commonSpeed: number | null): string {
  const fields = dimm
    ? [
      'Total Width: 72 bits', 'Data Width: 64 bits', `Size: ${dimm.sizeGb} GB`, 'Form Factor: DIMM', `Locator: ${slot}`, `Type: ${dimm.generation}`,
      `Type Detail: ${dimm.kind === 'LRDIMM' ? 'Synchronous LRDIMM' : 'Synchronous Registered (Buffered)'}`,
      `Speed: ${dimm.speed} MT/s`, 'Manufacturer: Nebula', `Part Number: ${dimm.partNumber}`, `Rank: ${dimm.ranks}`,
    ]
    : ['Total Width: Unknown', 'Data Width: Unknown', 'Size: No Module Installed', 'Form Factor: DIMM', `Locator: ${slot}`, 'Type: Unknown', 'Speed: Unknown', 'Part Number: Not Specified'];
  return [`Handle 0x${(0x1100 + index).toString(16).toUpperCase()}, DMI type 17, 92 bytes`, 'Memory Device', ...fields.map((field) => `\t${field}`), `\tConfigured Memory Speed: ${status === 'ok' && commonSpeed ? `${commonSpeed} MT/s` : 'Unknown'}`].join('\n');
}

export function dmidecode(state: State, id: ServerId): string {
  const { slots, speed } = state.servers[id].memory;
  const devices = slotIds.map((slot, index) => memoryDevice(slot, index, slots[slot], speed));
  return ['# dmidecode 3.6\nGetting SMBIOS data from sysfs.\nSMBIOS 3.3.0 present.', ...devices].join('\n\n');
}
