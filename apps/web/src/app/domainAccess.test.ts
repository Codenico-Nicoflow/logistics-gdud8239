import { describe, expect, it } from 'vitest';
import { canUseDomain } from '../lib/domainAccess';
import type { ModuleState, Role } from '../lib/types';
import { HUBS, visibleTabs, type Viewer } from './navConfig';

const MODULES: ModuleState = { companySplit: true, attendance: true, kits: true, quartermaster: true };
const viewer = (role: Role, armoryAccess: boolean, quartermasterAccess: boolean): Viewer => ({
  role,
  isPlatformAdmin: false,
  modules: MODULES,
  canChangeModules: false,
  armoryAccess,
  quartermasterAccess,
});
const tabIds = (v: Viewer): string[] => HUBS.flatMap((h) => visibleTabs(h, v).map((t) => t.id));

describe('canUseDomain', () => {
  it('lets admin into both and gives logistics exactly what is ticked', () => {
    expect(canUseDomain(viewer('admin', false, false), 'quartermaster')).toBe(true);
    expect(canUseDomain(viewer('logistics', true, false), 'armory')).toBe(true);
    expect(canUseDomain(viewer('logistics', true, false), 'quartermaster')).toBe(false);
    expect(canUseDomain(viewer('logistics', false, true), 'armory')).toBe(false);
  });

  it('never opens אפסנאות to another role, and leaves the armory to the roles that read it', () => {
    expect(canUseDomain(viewer('viewer', true, true), 'quartermaster')).toBe(false);
    expect(canUseDomain(viewer('viewer', true, false), 'armory')).toBe(true);
  });
});

describe('navigation by domain', () => {
  const armoryScreens = ['issue', 'documents', 'counts'];

  it('shows the armory screens to a logistics user who has the armory', () => {
    expect(tabIds(viewer('logistics', true, false))).toEqual(expect.arrayContaining(armoryScreens));
  });

  it('hides the armory screens from a quartermaster-only logistics user, but not the shared ones', () => {
    const ids = tabIds(viewer('logistics', false, true));
    for (const id of armoryScreens) expect(ids).not.toContain(id);
    expect(ids).toContain('soldiers');
    expect(ids).toContain('security');
  });

  it('leaves a viewer their read-only armory screen whatever the flags say', () => {
    expect(tabIds(viewer('viewer', false, false))).toContain('documents');
  });
});

describe('the אפסנאות hub', () => {
  const hubIds = (v: Viewer): string[] => HUBS.filter((h) => visibleTabs(h, v).length > 0).map((h) => h.id);

  it('shows to admin and to a logistics user who has it, while the module is on', () => {
    expect(hubIds(viewer('admin', true, false))).toContain('quartermaster');
    expect(hubIds(viewer('logistics', false, true))).toContain('quartermaster');
  });

  it('is absent for a logistics user without it, for other roles, and while the module is off', () => {
    expect(hubIds(viewer('logistics', true, false))).not.toContain('quartermaster');
    expect(hubIds(viewer('viewer', true, true))).not.toContain('quartermaster');
    expect(hubIds({ ...viewer('admin', true, true), modules: { ...MODULES, quartermaster: false } })).not.toContain('quartermaster');
  });
});

describe('no screen leaks across the worlds', () => {
  // The only screens that belong to neither world. A new screen with no `domain` fails here until it is tagged or
  // added to this list on purpose.
  const NEUTRAL = ['soldiers', 'attendance', 'help', 'notifications', 'security'];
  const worldOf = (id: string): 'armory' | 'quartermaster' | undefined => HUBS.flatMap((h) => h.tabs).find((t) => t.id === id)?.domain;

  it.each([
    ['a quartermaster-only user', viewer('logistics', false, true), 'quartermaster'],
    ['an armory-only user', viewer('logistics', true, false), 'armory'],
  ] as const)('%s opens only screens of their own world or a neutral one', (_name, v, world) => {
    for (const id of tabIds(v)) expect(NEUTRAL.includes(id) || worldOf(id) === world, id).toBe(true);
  });
});
