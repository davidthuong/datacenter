import type { State, SwitchId } from './types';

export function parseSwitchInterface(value: string, switchId: SwitchId, knownPorts: Record<string, unknown>): string | undefined {
  const normalized = value.toLocaleLowerCase().replace(/\s+/g, '');
  const match = normalized.match(/^(?:gi|g|gigabitethernet)1\/0\/?(\d+)$/);
  if (!match) return undefined;
  const id = `${switchId}-port-${Number(match[1])}`;
  return knownPorts[id] ? id : undefined;
}

export function parseCliCommand(line: string): string[] {
  return line.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
}

export function formatNms(state: State): string {
  return Object.values(state.ports)
    .filter((port) => port.deviceId.startsWith('srv-'))
    .map((port) => `${port.deviceId} ${port.kind}`)
    .join('\n');
}

export function formatSwitchPrompt(switchId: SwitchId, mode: 'exec' | 'config' | 'interface'): string {
  const suffix = mode === 'config' ? '(config)' : mode === 'interface' ? '(config-if)' : '';
  return `${switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'}${suffix}# `;
}
