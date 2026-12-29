import type { IncidentCode, State } from './types';

/** Each code is recorded once per target. */
export function addIncident(state: State, code: IncidentCode, targetId: string, message: string): void {
  if (!state.incidents.some((item) => item.code === code && item.targetId === targetId)) state.incidents.push({ code, targetId, message });
}
