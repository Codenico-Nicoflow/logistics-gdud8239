import { useEffect, useState } from 'react';
import { useModulesQuery } from '../../lib/api';
import { MODULE_IDS, type ModuleId, type ModuleState } from '../../lib/types';

/** אפסנאות is off by default on the server, so a failed read must not offer it either. */
const FALLBACK = Object.fromEntries(MODULE_IDS.map((id) => [id, id !== 'quartermaster'])) as ModuleState;

/**
 * Which optional parts this battalion uses. If the answer cannot be had, everything older counts as on (אפסנאות
 * as off): the server is the real gate and refuses what is off, so a failed read must not hide a part that is on.
 *
 * `isLoading` is true for the first answer only. A query that failed is fetched again whenever another screen
 * subscribes to it, which flips RTK's own flag back to loading; the app gates its routes on this flag, so every
 * screen that read the modules would unmount itself, subscribe again, and loop on a spinner.
 */
export function useModules(): { isOn: (id: ModuleId) => boolean; enabled: ModuleState; canChange: boolean; isLoading: boolean } {
  const { data, isLoading: fetchingFirst } = useModulesQuery();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!fetchingFirst) setSettled(true);
  }, [fetchingFirst]);
  const enabled = data?.enabled ?? FALLBACK;
  return { isOn: (id) => enabled[id], enabled, canChange: data?.canChange ?? false, isLoading: fetchingFirst && !settled };
}
