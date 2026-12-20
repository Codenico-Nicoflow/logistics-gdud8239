import { he } from '../i18n/he';
import { canUseDomain, type Domain, type DomainSubject } from '../lib/domainAccess';
import type { ModuleId, ModuleState, Role } from '../lib/types';

/**
 * The one place that says which screens exist, how they are grouped into rail entries ("hubs") with
 * tabs, and which roles may open each. The rail (Shell) and the router (App) both derive from this, so
 * a role list can never say one thing in the menu and another in the routes.
 *
 * SHLISHUT/SAMGAD/COMPANY_CMDR are narrow by design: each sees only the screens built for it, nothing
 * else — not even by typing a URL. They must be listed explicitly on every tab they may reach.
 */
export const ALL_ROLES: readonly Role[] = ['admin', 'logistics', 'viewer', 'SHLISHUT', 'SAMGAD', 'COMPANY_CMDR'];
const OLD_ROLES: readonly Role[] = ['admin', 'logistics', 'viewer'];
const STAFF: readonly Role[] = ['admin', 'logistics'];
const ADMIN: readonly Role[] = ['admin'];

export type HubId = 'issue' | 'quartermaster' | 'periods' | 'soldiers' | 'attendance' | 'reports' | 'equipment' | 'system' | 'notifications' | 'help' | 'security';
export type TabId =
  | 'issue'
  | 'documents'
  | 'attention'
  | 'armoryImport'
  | 'qmIssue'
  | 'qmGrid'
  | 'qmRasaps'
  | 'qmSummary'
  | 'qmImport'
  | 'qmCatalog'
  | 'ifsun'
  | 'servicePeriods'
  | 'companyAllocation'
  | 'soldiers'
  | 'attendance'
  | 'summary'
  | 'companySplit'
  | 'counts'
  | 'dailyMovements'
  | 'intakeLog'
  | 'qmMovements'
  | 'openHoldings'
  | 'qmOpenHoldings'
  | 'catalog'
  | 'intake'
  | 'kits'
  | 'naming'
  | 'companies'
  | 'identity'
  | 'modules'
  | 'slack'
  | 'notifications'
  | 'battalions'
  | 'users'
  | 'backups'
  | 'help'
  | 'security';

export type TabDef = {
  id: TabId;
  /** Relative to the hub; '' is the hub's own address (its index tab). */
  path: string;
  label: string;
  roles: readonly Role[];
  /** Only the platform operator sees it, whatever their role: it spans battalions or is not partitioned by one. */
  platformOnly?: boolean;
  /** An optional part of the product: absent while the battalion has that module switched off. */
  module?: ModuleId;
  /** Which logistics world the screen belongs to: a logistics user only sees the worlds ticked on their account. */
  domain?: Domain;
  /** In a hub that has `books`: the book this screen is a chip of. */
  book?: string;
  /** The chip's short label (the book's tab already names the world); `label` stays the full name. */
  chip?: string;
};

/** A top-level tab that groups several screens, which show as chips under it. */
export type BookDef = { id: string; label: string };

/** Who is looking: what decides which screens exist for them. */
export type Viewer = {
  role: Role;
  isPlatformAdmin: boolean;
  modules: ModuleState;
  canChangeModules: boolean;
  armoryAccess: boolean;
  quartermasterAccess: boolean;
};

export type HubGroup = 'work' | 'admin' | 'account';

export type HubDef = {
  id: HubId;
  path: string;
  label: string;
  group: HubGroup;
  tabs: readonly TabDef[];
  /** When set, the hub's top tabs are these books and each tab with a `book` is a chip inside its book. */
  books?: readonly BookDef[];
};

export const HUBS: readonly HubDef[] = [
  {
    id: 'issue',
    path: '/issue',
    label: he.nav.hubs.issue,
    group: 'work',
    tabs: [
      { id: 'issue', path: '', label: he.nav.issue, roles: STAFF, domain: 'armory' },
      { id: 'documents', path: 'documents', label: he.nav.documents, roles: OLD_ROLES, domain: 'armory' },
      { id: 'ifsun', path: 'ifsun', label: he.nav.ifsun, roles: STAFF, domain: 'armory' },
      { id: 'attention', path: 'attention', label: he.nav.attention, roles: STAFF, domain: 'armory' },
      { id: 'armoryImport', path: 'import', label: he.nav.armoryImport, roles: ADMIN, domain: 'armory' },
    ],
  },
  {
    // אפסנאות: its own world, kept apart from the armory (own catalog, stock and forms). Only the people given
    // it on their account see it, and only while the battalion has the module on.
    id: 'quartermaster',
    path: '/quartermaster',
    label: he.nav.hubs.quartermaster,
    group: 'work',
    tabs: [
      { id: 'qmIssue', path: '', label: he.nav.qmIssue, roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
      { id: 'qmGrid', path: 'soldiers', label: he.nav.qmGrid, roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
      { id: 'qmRasaps', path: 'rasaps', label: he.nav.qmRasaps, roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
      { id: 'qmImport', path: 'import', label: he.nav.qmImport, roles: ADMIN, module: 'quartermaster', domain: 'quartermaster' },
    ],
  },
  {
    id: 'periods',
    path: '/periods',
    label: he.nav.hubs.periods,
    group: 'work',
    tabs: [
      { id: 'servicePeriods', path: '', label: he.nav.servicePeriods, roles: ['admin', 'logistics', 'SAMGAD'], domain: 'armory' },
      { id: 'companyAllocation', path: 'by-soldier', label: he.nav.companyAllocation, roles: ['admin', 'COMPANY_CMDR'], module: 'companySplit', domain: 'armory' },
    ],
  },
  {
    id: 'soldiers',
    path: '/soldiers',
    label: he.nav.soldiers,
    group: 'work',
    tabs: [{ id: 'soldiers', path: '', label: he.nav.soldiers, roles: ALL_ROLES }],
  },
  {
    id: 'reports',
    path: '/reports',
    label: he.nav.hubs.reports,
    group: 'work',
    // Two books, one per world, with the individual reports as chips inside: eight screens side by side was too
    // many tabs. Every screen keeps its own address, so links and bookmarks still work.
    books: [
      { id: 'armory', label: he.nav.reportBooks.armory },
      { id: 'quartermaster', label: he.nav.reportBooks.quartermaster },
    ],
    tabs: [
      { id: 'summary', path: '', label: he.nav.summary, chip: he.nav.chips.summary, book: 'armory', roles: STAFF, domain: 'armory' },
      { id: 'companySplit', path: 'companies', label: he.nav.companySplit, chip: he.nav.chips.companySplit, book: 'armory', roles: ['admin', 'logistics', 'SAMGAD'], module: 'companySplit', domain: 'armory' },
      { id: 'counts', path: 'counts', label: he.nav.counts, chip: he.nav.chips.counts, book: 'armory', roles: STAFF, domain: 'armory' },
      { id: 'dailyMovements', path: 'movements', label: he.nav.dailyMovements, chip: he.nav.chips.dailyMovements, book: 'armory', roles: STAFF, domain: 'armory' },
      { id: 'intakeLog', path: 'intake-log', label: he.nav.intakeLog, chip: he.nav.chips.intakeLog, book: 'armory', roles: STAFF, domain: 'armory' },
      { id: 'openHoldings', path: 'open-holdings', label: he.nav.openHoldings, chip: he.nav.chips.openHoldings, book: 'armory', roles: STAFF, domain: 'armory' },
      // The אפסנאות keeps its own books apart from the armory's, so its reports sit in their own book, each named
      // for what it covers: a person looking for "the summary" finds both and can tell which is which.
      { id: 'qmSummary', path: 'qm-summary', label: he.nav.qmSummary, chip: he.nav.chips.qmSummary, book: 'quartermaster', roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
      { id: 'qmMovements', path: 'qm-movements', label: he.nav.qmMovements, chip: he.nav.chips.qmMovements, book: 'quartermaster', roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
      { id: 'qmOpenHoldings', path: 'qm-open-holdings', label: he.nav.qmOpenHoldings, chip: he.nav.chips.openHoldings, book: 'quartermaster', roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
    ],
  },
  {
    id: 'equipment',
    path: '/equipment',
    label: he.nav.hubs.equipment,
    group: 'admin',
    tabs: [
      { id: 'catalog', path: '', label: he.nav.catalog, roles: ADMIN },
      { id: 'intake', path: 'intake', label: he.nav.intake, roles: ADMIN },
      { id: 'kits', path: 'kits', label: he.nav.kits, roles: ADMIN, module: 'kits' },
      { id: 'naming', path: 'naming', label: he.nav.naming, roles: ADMIN },
      // The אפסנאות's catalog and stock, beside the armory's. Logistics with אפסנאות receives and writes off here; only admin edits items.
      { id: 'qmCatalog', path: 'qm-catalog', label: he.nav.qmCatalog, roles: STAFF, module: 'quartermaster', domain: 'quartermaster' },
    ],
  },
  {
    id: 'system',
    path: '/system',
    label: he.nav.hubs.system,
    group: 'admin',
    // Three books so eight tabs do not sit side by side, as in דוחות. Every screen keeps its own address.
    books: [
      { id: 'org', label: he.nav.systemBooks.org },
      { id: 'settings', label: he.nav.systemBooks.settings },
      { id: 'platform', label: he.nav.systemBooks.platform },
    ],
    tabs: [
      { id: 'users', path: '', label: he.nav.users, chip: he.nav.chips.users, book: 'org', roles: ADMIN },
      { id: 'companies', path: 'companies', label: he.nav.companies, chip: he.nav.chips.companies, book: 'org', roles: ADMIN },
      { id: 'identity', path: 'identity', label: he.nav.identity, chip: he.nav.chips.identity, book: 'org', roles: ADMIN },
      { id: 'modules', path: 'modules', label: he.nav.modules, chip: he.nav.chips.modules, book: 'settings', roles: ADMIN, platformOnly: true },
      { id: 'slack', path: 'slack', label: he.nav.slack, chip: he.nav.chips.slack, book: 'settings', roles: ADMIN, platformOnly: true },
      { id: 'battalions', path: 'battalions', label: he.nav.battalions, chip: he.nav.chips.battalions, book: 'platform', roles: ADMIN, platformOnly: true },
      { id: 'backups', path: 'backups', label: he.nav.backups, chip: he.nav.chips.backups, book: 'platform', roles: ADMIN, platformOnly: true },
    ],
  },
  {
    // The logistics staff's own days, unrelated to the day-to-day issuing work and not about reserve
    // soldiers: it sits under ניהול, where admin manages it and logistics can open it to view.
    id: 'attendance',
    path: '/attendance',
    label: he.nav.attendance,
    group: 'admin',
    tabs: [{ id: 'attendance', path: '', label: he.nav.attendance, roles: STAFF, module: 'attendance' }],
  },
  {
    id: 'help',
    path: '/help',
    label: he.nav.help,
    group: 'account',
    tabs: [{ id: 'help', path: '', label: he.nav.help, roles: STAFF }],
  },
  {
    // Every person who can receive notifications turns them on for their own devices here.
    id: 'notifications',
    path: '/notifications',
    label: he.nav.notifications,
    group: 'account',
    tabs: [{ id: 'notifications', path: '', label: he.nav.notifications, roles: STAFF }],
  },
  {
    id: 'security',
    path: '/security',
    label: he.nav.security,
    group: 'account',
    tabs: [{ id: 'security', path: '', label: he.nav.security, roles: ALL_ROLES }],
  },
];

/** The books of a hub that this person can open anything in, each with the tabs (chips) they may open. */
export function visibleBooks(hub: HubDef, viewer: Viewer): { book: BookDef; tabs: TabDef[] }[] {
  const tabs = visibleTabs(hub, viewer);
  return (hub.books ?? [])
    .map((book) => ({ book, tabs: tabs.filter((t) => t.book === book.id) }))
    .filter((b) => b.tabs.length > 0);
}

export function tabAddress(hub: HubDef, tab: TabDef): string {
  return tab.path ? `${hub.path}/${tab.path}` : hub.path;
}

/** Full address of a screen, for code that links to one (e.g. ניפוק → the soldier's signatures). */
export function addressOf(tabId: TabId): string {
  for (const hub of HUBS) {
    const tab = hub.tabs.find((t) => t.id === tabId);
    if (tab) return tabAddress(hub, tab);
  }
  throw new Error(`No screen registered for tab "${tabId}"`);
}

export function visibleTabs(hub: HubDef, viewer: Viewer): TabDef[] {
  return hub.tabs.filter(
    (t) =>
      t.roles.includes(viewer.role) &&
      (!t.platformOnly || viewer.isPlatformAdmin) &&
      (!t.module || viewer.modules[t.module]) &&
      (!t.domain || canUseDomain(viewer, t.domain)),
  );
}

/**
 * Whether the screen at `address` belongs to a world this person works in. Roles and modules are not judged here
 * (the guide has its own audience); this is for content that must not describe a world the person is not in.
 */
export function worldOpenTo(address: string, subject: DomainSubject): boolean {
  for (const hub of HUBS) {
    const tab = hub.tabs.find((t) => tabAddress(hub, t) === address);
    if (tab) return !tab.domain || canUseDomain(subject, tab.domain);
  }
  return true;
}

/** A hub with no tab the role may open is not offered at all. */
export function visibleHubs(viewer: Viewer): HubDef[] {
  return HUBS.filter((h) => visibleTabs(h, viewer).length > 0);
}

/** Where a hub's rail link goes: the first tab this role may open. */
export function hubEntryAddress(hub: HubDef, viewer: Viewer): string {
  const [first] = visibleTabs(hub, viewer);
  return first ? tabAddress(hub, first) : hub.path;
}

export function defaultPathFor(viewer: Viewer): string {
  const isOpen = (id: TabId): boolean => HUBS.some((h) => visibleTabs(h, viewer).some((t) => t.id === id));
  // A logistics user who works only in אפסנאות has no ניפוק of the armory to land on: his own ניפוק is the one.
  const wanted = isOpen(landingTab(viewer.role)) ? landingTab(viewer.role) : 'qmIssue';
  const open = isOpen(wanted);
  // A company commander lands on a screen that belongs to a module; with it off, the one screen every
  // role always has is the only place that cannot bounce them forever.
  return open ? addressOf(wanted) : addressOf('security');
}

function landingTab(role: Role): TabId {
  if (role === 'SHLISHUT') return 'soldiers';
  if (role === 'SAMGAD') return 'servicePeriods';
  if (role === 'COMPANY_CMDR') return 'companyAllocation';
  // A viewer has no ניפוק; sending it there bounced between the catch-all and the index forever.
  if (role === 'viewer') return 'documents';
  return 'issue';
}

/**
 * Addresses from before screens were grouped under hubs. Bookmarks, the printed guide and old links
 * keep working; whoever lands on a new address they may not open is bounced by the catch-all as before.
 */
export const LEGACY_REDIRECTS: Record<string, TabId> = {
  '/system/notifications': 'notifications',
  '/documents': 'documents',
  '/ifsun': 'ifsun',
  '/service-periods': 'servicePeriods',
  '/company-allocation': 'companyAllocation',
  '/summary': 'summary',
  '/company-split': 'companySplit',
  '/counts': 'counts',
  '/daily-movements': 'dailyMovements',
  '/catalog': 'catalog',
  '/intake': 'intake',
  '/kits': 'kits',
  '/naming': 'naming',
  '/users': 'users',
  '/backups': 'backups',
  // The אפסנאות catalog and summary lived under the אפסנאות entry for a day, before they moved next to the armory's.
  '/quartermaster/catalog': 'qmCatalog',
  '/quartermaster/summary': 'qmSummary',
};
