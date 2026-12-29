import type { NetworkConfig, State } from './types';
import { BACKUP_DATA_IP, BACKUP_HOSTNAME, GATEWAY_IP, LAPTOP_IP, otherHosts, serverRecords } from './scenario';

export function isIpv4(value: string): boolean {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

function ipNumber(value: string): number {
  return value.split('.').reduce((total, part) => total * 256 + Number(part), 0);
}

export function sameSubnet(first: string, second: string, prefix: number): boolean {
  const blockSize = 2 ** (32 - prefix);
  return Math.floor(ipNumber(first) / blockSize) === Math.floor(ipNumber(second) / blockSize);
}

export function isHostname(value: string): boolean {
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(value);
}

export function isNetworkConfig(value: unknown): value is NetworkConfig {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return Object.keys(item).length === 6
    && (item.nic === 'eno1' || item.nic === 'eno2')
    && [item.ip, item.gateway, item.dns].every((address) => typeof address === 'string' && isIpv4(address))
    && typeof item.prefix === 'number' && Number.isInteger(item.prefix) && item.prefix >= 1 && item.prefix <= 32
    && typeof item.hostname === 'string' && isHostname(item.hostname);
}

const otherAddresses = new Set([GATEWAY_IP, ...otherHosts.map((host) => host.ip), ...serverRecords.map((record) => record.dataIp).filter((ip) => ip !== BACKUP_DATA_IP)]);

/** The address the running system took from another machine, if any. */
export function conflictingAddress(state: State): string | null {
  const network = state.system?.network;
  return state.screen === 'os' && network?.nic === 'eno1' && otherAddresses.has(network.ip) ? network.ip : null;
}

/** Can the laptop in the office reach the installed system? */
export function isReachable(state: State): boolean {
  if (!state.system || state.screen !== 'os' || conflictingAddress(state)) return false;
  const { nic, ip, prefix, gateway } = state.system.network;
  return nic === 'eno1' && gateway === GATEWAY_IP && sameSubnet(ip, gateway, prefix) && !sameSubnet(ip, LAPTOP_IP, prefix);
}

export type HostLookup =
  | { kind: 'unknown-name' }
  | { kind: 'address'; ip: string; owner: 'backup' | 'other-server' | 'bmc' | 'gateway' | 'nobody' };

/** Resolves a name or address typed on the laptop. The records decide names, not what the installer was told. */
export function lookUpHost(state: State, value: string): HostLookup {
  const name = value.toLowerCase();
  const byName = name === BACKUP_HOSTNAME ? BACKUP_DATA_IP
    : otherHosts.find((host) => host.name === name)?.ip ?? serverRecords.find((record) => record.name.toLowerCase() === name)?.dataIp;
  const ip = byName ?? (isIpv4(name) ? name : null);
  if (!ip) return { kind: 'unknown-name' };
  if (serverRecords.some((record) => record.bmcIp === ip)) return { kind: 'address', ip, owner: 'bmc' };
  if (ip === GATEWAY_IP) return { kind: 'address', ip, owner: 'gateway' };
  if (otherAddresses.has(ip)) return { kind: 'address', ip, owner: 'other-server' };
  if (state.system?.network.ip === ip) return { kind: 'address', ip, owner: 'backup' };
  return { kind: 'address', ip, owner: 'nobody' };
}

/** Does an address answer a ping from the laptop? */
export function answers(state: State, host: Extract<HostLookup, { kind: 'address' }>): boolean {
  if (host.owner === 'backup') return isReachable(state);
  if (host.owner !== 'other-server') return host.owner !== 'nobody';
  const record = serverRecords.find((item) => item.dataIp === host.ip);
  return !record || record.id === 'srv-bak01' || state.otherServersPowered[record.id];
}
