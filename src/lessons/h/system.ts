import type { NetworkConfig, State, VolumeId } from './types';
import { startService } from './backup-service';
import { locate } from './filesystem';
import { mountAtBoot } from './fstab';
import { backupRecord, freshSystemFiles, nextHostKey } from './scenario';

/** Puts a fresh system on an already erased volume. It becomes the one that boots. */
export function installSystem(state: State, volume: VolumeId, version: '12.4' | '10.9', network: NetworkConfig): void {
  state.system = {
    volume,
    version,
    network: { ...network },
    hostKey: nextHostKey(state.installs),
    boots: 0,
    files: freshSystemFiles(version, network),
    mounts: [],
    repositories: {},
    service: { installed: false, enabled: false, status: 'inactive', loaded: null, failure: null },
    lastBoot: null,
    configChangedSinceBoot: false,
    checkedSinceBoot: false,
    editor: null,
    fstabEdited: false,
    journal: [],
  };
  state.systems[volume] = state.system;
  state.installs += 1;
}

/** Is DATA what one sees at the directory of the backups? */
export function dataAtBackupPath(state: State): boolean {
  const place = locate(state, backupRecord.dataMount);
  return place.partition === 'data' && place.path === '/';
}

/** Runs on every boot of the installed system and decides what the console shows next. */
export function startSystem(state: State): void {
  const system = state.system!;
  system.boots += 1;
  Object.assign(system.service, { status: 'inactive', loaded: null, failure: null });
  const healthy = mountAtBoot(state);
  state.screen = healthy ? 'os' : 'emergency';
  if (healthy && system.service.enabled) startService(state);
  system.lastBoot = { dataAtBackupPath: dataAtBackupPath(state), serviceActive: system.service.status === 'active' };
  system.configChangedSinceBoot = false;
  system.checkedSinceBoot = false;
}
