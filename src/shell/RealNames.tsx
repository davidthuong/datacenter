import { bmcNames, type BmcName } from './bmc-names';

/** Small print under a Nebula RMC button or page: its name on iDRAC and iLO. */
export function RealNames({ of }: { of: BmcName }) {
  const { idrac, ilo } = bmcNames[of];
  return <small className="real-names"><b>iDRAC</b> {idrac} · <b>iLO</b> {ilo}</small>;
}
