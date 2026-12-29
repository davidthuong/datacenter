import type { NetworkConfig, State, VolumeId } from './types';
import { freshSystemFiles, nextHostKey } from './scenario';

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
  };
  state.systems[volume] = state.system;
  state.installs += 1;
}

/** Runs on every boot of the installed system and decides what the console shows next. */
export function startSystem(state: State): void {
  const system = state.system!;
  system.boots += 1;
  system.mounts = [{ source: 'root', target: '/', readOnly: false }, { source: 'boot', target: '/boot', readOnly: false }, { source: 'efi', target: '/boot/efi', readOnly: false }];
  system.service = { ...system.service, status: 'inactive', loaded: null, failure: null };
  // PART 2: replace the fixed mounts above with /etc/fstab (which may end in emergency mode), then start enabled services.
  state.screen = 'os';
  system.lastBoot = { dataAtBackupPath: false, serviceActive: false };
  system.configChangedSinceBoot = false;
  system.checkedSinceBoot = false;
}
