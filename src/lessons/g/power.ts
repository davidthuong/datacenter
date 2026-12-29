import type { PduId, PsuStatus, ServerId, State } from './types';
import { powerRecords, serverLoadMa } from './scenario';

export const BREAKER_MA = 16000;
export const LIMIT_MA = 12800;

export function isServerId(value: string): value is ServerId {
  return value === 'srv-fs01' || value === 'srv-db01' || value === 'srv-app02'
    || value === 'srv-bak01' || value === 'srv-app03' || value === 'srv-web01' || value === 'srv-web02';
}

export function isRunning(state: State, serverId: ServerId | string): boolean {
  if (!isServerId(serverId)) return false;
  if (serverId === 'srv-app02') return state.poweredOn;
  if (serverId === 'srv-fs01' || serverId === 'srv-db01') return !Boolean(state.mounts[serverId]?.off);
  return Boolean(state.devices[serverId]?.powered);
}

export function setRunning(state: State, serverId: ServerId, running: boolean): void {
  if (serverId === 'srv-app02') {
    state.poweredOn = running;
    if (!running) {
      state.dataIp = { persistent: false };
      state.console = 'laptop';
      state.crashCartOpen = false;
    } else if (state.dataProfile.method === 'manual' && state.dataProfile.ip) {
      state.dataIp = { ...state.dataProfile, persistent: true };
    }
    return;
  }
  if (serverId === 'srv-fs01' || serverId === 'srv-db01') {
    if (running) delete state.mounts[serverId].off;
    else state.mounts[serverId].off = true;
    return;
  }
  state.devices[serverId].powered = running;
}

function recordFor(_state: State, psuCableId: string) {
  return powerRecords.find((row) => row.cableId === psuCableId);
}

export function installed(state: State, pduId: PduId): boolean {
  const fixture = state.fixtures[pduId];
  return Boolean(fixture && fixture.position === 'in' && fixture.screws.top && fixture.screws.bottom);
}

export function feedLive(state: State, pduId: PduId): boolean {
  return installed(state, pduId) && (pduId === 'pdu-b' || !state.feedCut);
}

export function pduStatus(state: State, pduId: PduId): { live: boolean; feedLive: boolean; breakerTripped: boolean; installed: boolean; milliamps: number } {
  const feed = feedLive(state, pduId);
  const tripped = state.breakerTripped[pduId];
  const live = feed && !tripped;
  return {
    live,
    feedLive: feed,
    breakerTripped: tripped,
    installed: installed(state, pduId),
    milliamps: live ? pduLoadMa(state, pduId) : 0,
  };
}

export function psuStatus(state: State, psuCableId: string): PsuStatus {
  const record = recordFor(state, psuCableId);
  const cable = state.cables[psuCableId];
  const outlet = cable?.connectedTo ? state.outlets[cable.connectedTo] : undefined;
  const pduId = outlet?.deviceId === 'pdu-a' || outlet?.deviceId === 'pdu-b' ? outlet.deviceId : undefined;
  const outletNumber = outlet?.index;
  const server = record?.deviceId;
  const load = server ? (isRunning(state, server) ? serverLoadMa[server] : 0) : 0;
  const liveCount = server ? livePsuCount(state, server) : 0;
  const milliamps = server && liveCount > 0 && livePsuIds(state, server).includes(psuCableId) ? Math.floor(load / liveCount) : 0;
  const live = Boolean(cable?.connectedTo && outlet && pduId && pduStatus(state, pduId).live && !state.loosePsus[psuCableId]);
  return { live, ...(pduId ? { pduId } : {}), ...(outletNumber !== undefined ? { outletNumber } : {}), milliamps };
}

export function livePsuIds(state: State, serverId: ServerId): string[] {
  return powerRecords.filter((row) => row.deviceId === serverId && psuStatusBasic(state, row.cableId)).map((row) => row.cableId);
}

function psuStatusBasic(state: State, psuCableId: string): boolean {
  const cable = state.cables[psuCableId];
  const outlet = cable?.connectedTo && state.outlets[cable.connectedTo];
  if (!cable?.connectedTo || !outlet || state.loosePsus[psuCableId]) return false;
  const pduId = outlet.deviceId;
  return (pduId === 'pdu-a' || pduId === 'pdu-b')
    && feedLive(state, pduId)
    && !state.breakerTripped[pduId];
}

export function livePsuCount(state: State, serverId: ServerId): number {
  return livePsuIds(state, serverId).length;
}

export function pduLoadMa(state: State, pduId: PduId): number {
  let total = 0;
  for (const serverId of ['srv-fs01', 'srv-db01', 'srv-app02', 'srv-bak01', 'srv-app03', 'srv-web01', 'srv-web02'] as ServerId[]) {
    if (!isRunning(state, serverId)) continue;
    const live = livePsuIds(state, serverId);
    if (!live.length) continue;
    const serverLoad = serverLoadMa[serverId];
    for (const cableId of live) {
      const cable = state.cables[cableId];
      const outlet = cable?.connectedTo ? state.outlets[cable.connectedTo] : undefined;
      if (outlet?.deviceId === pduId) total += Math.floor(serverLoad / live.length);
    }
    const remainder = serverLoad - Math.floor(serverLoad / live.length) * live.length;
    if (remainder > 0) {
      const firstLive = live[0];
      const firstCable = state.cables[firstLive];
      const firstOutlet = firstCable?.connectedTo ? state.outlets[firstCable.connectedTo] : undefined;
      if (firstOutlet?.deviceId === pduId) total += remainder;
    }
  }
  return total;
}

export function allPowerRecordsCorrect(state: State): boolean {
  return powerRecords.every((row) => state.cables[row.cableId]?.connectedTo === row.outletId && psuStatus(state, row.cableId).live);
}
