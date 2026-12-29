import { RECORDED_GB, serverIds, serverRecords, TOTAL_SESSIONS } from './scenario';
import type { IncidentCode, ServerId, State } from './types';

export type PoolStatus = 'ACTIVE' | 'DRAINING' | 'DRAINED' | 'DOWN';

const PER_MINUTE = 5;

export function poolStatus(state: State, id: ServerId): PoolStatus {
  const { power, inPool, sessions } = state.servers[id];
  if (power !== 'running') return 'DOWN';
  if (inPool) return 'ACTIVE';
  return sessions > 0 ? 'DRAINING' : 'DRAINED';
}

const activeServers = (state: State): ServerId[] => serverIds.filter((id) => poolStatus(state, id) === 'ACTIVE');

/** Harm to users is recorded every time, any other mistake once. */
export function addIncident(state: State, code: IncidentCode, message: string): void {
  const repeats = code === 'users-cut' || code === 'service-down';
  if (repeats || !state.incidents.some((incident) => incident.code === code)) state.incidents.push({ code, message, minute: state.minutes });
}

/** Lets time pass, minute by minute. The effect of an action comes first, its minutes after that. */
export function advance(state: State, minutes: number): void {
  for (let minute = 0; minute < minutes; minute += 1) {
    state.minutes += 1;
    moveSessions(state);
  }
}

function moveSessions(state: State): void {
  const { app05, app06 } = state.servers;
  const active = activeServers(state);
  if (active.length === 2) {
    app05.sessions += Math.max(-PER_MINUTE, Math.min(PER_MINUTE, serverRecords.app05.share - app05.sessions));
    app06.sessions = TOTAL_SESSIONS - app05.sessions;
    return;
  }
  for (const id of serverIds) if (!active.includes(id)) state.servers[id].sessions = Math.max(0, state.servers[id].sessions - PER_MINUTE);
  if (active.length === 1) takeTheRest(state, active[0]);
}

/** The only active server carries everybody who is not on the other one. */
function takeTheRest(state: State, id: ServerId): void {
  const other = id === 'app05' ? 'app06' : 'app05';
  state.servers[id].sessions = TOTAL_SESSIONS - state.servers[other].sessions;
}

/** Every change of power or pool membership goes through here, so its effect on the service is always recorded. */
export function changeService(state: State, change: () => void): void {
  const before = activeServers(state);
  change();
  const after = activeServers(state);
  if (before.length && !after.length) addIncident(state, 'service-down', 'Không còn máy nào trong cụm web nhận khách, dịch vụ bị gián đoạn. Lẽ ra lúc nào cũng phải có một máy ACTIVE.');
  if (!before.includes('app05') && after.includes('app05')) state.facts.joinedChecked = state.facts.memoryChecked && state.servers.app05.memory.totalGb === RECORDED_GB;
}

/** The users on a server that stops lose their session and come back on the other one. */
export function cutSessions(state: State, id: ServerId): void {
  const server = state.servers[id];
  if (server.sessions) addIncident(state, 'users-cut', `${serverRecords[id].name} ngừng chạy khi còn ${server.sessions} phiên, khách đang dùng bị ngắt. Lẽ ra phải rút máy khỏi cụm và chờ về 0 phiên.`);
  server.sessions = 0;
  const [other] = activeServers(state).filter((item) => item !== id);
  if (other) takeTheRest(state, other);
}
