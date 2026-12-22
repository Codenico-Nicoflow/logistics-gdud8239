import { createApi, fetchBaseQuery, type BaseQueryFn } from '@reduxjs/toolkit/query/react';
import type {
  AuthUser,
  Company,
  BattalionInfo,
  ModulesInfo,
  SlackOverview,
  PushStatus,
  PushSendOutcome,
  PushSubscriptionBody,
  NotificationsList,
  CreatedBattalion,
  NewBattalionInput,
  PlatformBattalion,
  CompanyInfo,
  CountSheet,
  CountShift,
  DeletionCheck,
  ItemKitChange,
  ItemKitDetail,
  ItemKitSummary,
  QmCount,
  QmCountListRow,
  QmForm,
  QmFormSummary,
  QmGrid,
  ArmoryImportPlan,
  AttentionList,
  ArmoryImportResult,
  QmImportPlan,
  QmImportResult,
  QmRasapCompany,
  QmResetCounts,
  QmSummary,
  OpenHoldingsReport,
  OpenHoldingsWorld,
  QmItem,
  QmLogRow,
  QmMovementKind,
  QmMovement,
  QmSoldierState,
  ItemCategory,
  InstanceStatus,
  DbBackup,
  PublicUser,
  TeamMember,
  Week,
  Item,
  ItemInstance,
  MatrixRow,
  IfsunRecord,
  IfsunStatus,
  MovementAction,
  MovementRow,
  Paginated,
  Signature,
  SoldierSummary,
  ReceiptHint,
  Snapshot,
  SummaryRow,
  MesakemSheet,
  SoldierEraseCounts,
  SoldierErasePreview,
  MesakemHistoryEntry,
  MesakemSnapshot,
  RecentCountSession,
  NewSoldier,
  SoldierDetail,
  ServicePeriod,
  NewServicePeriod,
  CompanyAllocationRow,
  CompanySoldierRef,
  SoldierAllocationRow,
  IssueForm,
  IssueFormSummary,
  NewIssueForm,
  NewIntake,
  IntakeDuplicate,
  IntakeResult,
  IntakeRecord,
  IntakeRecordKind,
  ItemDetail,
  IssueBundleLine,
  AvailableInstance,
  SignatureHolder,
  SetupLink,
  SecurityEventRow,
  LoginResult,
  MfaStatus,
  MfaEnrolStart,
  MfaOverview,
} from './types';

/**
 * Tokens live in httpOnly cookies, so every request must send credentials and
 * no token is ever read by this code.
 */
const rawBaseQuery = fetchBaseQuery({
  baseUrl: '/api',
  credentials: 'include',
});

/**
 * On a 401 the access token has usually just expired; one refresh attempt is
 * made and the original request retried, so a shift is not interrupted every
 * fifteen minutes.
 */
const baseQueryWithRefresh: BaseQueryFn = async (args, api, extraOptions) => {
  let result = await rawBaseQuery(args, api, extraOptions);

  if (result.error?.status === 401) {
    const refresh = await rawBaseQuery(
      { url: '/auth/refresh', method: 'POST' },
      api,
      extraOptions,
    );
    if (!refresh.error) {
      result = await rawBaseQuery(args, api, extraOptions);
    }
  }
  return result;
};

/**
 * What each kind of change touches. A mutation names the kind of change it makes, not a hand-picked list, so a
 * new screen that reads one of these tags is refreshed by every mutation that can move its numbers.
 * Invalidating a tag nobody is looking at costs nothing: only mounted queries refetch.
 */
/** Who holds what changed (issue, return, a 1008, an import): holdings, stock on hand, every figure built on them. */
const HOLDINGS_CHANGED = [
  'Signatures', 'Soldiers', 'Items', 'Reports', 'Movements', 'Mesakem', 'Counts', 'Allocations', 'Attention', 'IssueForms',
] as const;

/** Stock moved with no soldier involved (קליטה, a מסד added or removed, a unit sent to repair). */
const STOCK_CHANGED = ['Items', 'Reports', 'Counts', 'Mesakem', 'Attention', 'Allocations'] as const;

/** An item itself was edited, reordered or deleted: its name, flags and place show on almost every screen. */
const CATALOG_CHANGED = [
  'Items', 'Reports', 'Kits', 'Signatures', 'Attention', 'Counts', 'Mesakem', 'Allocations', 'Movements', 'Ifsun', 'IssueForms',
] as const;

/** A soldier's record changed (company, name, enlistment): every list and grid that places him. */
const SOLDIER_CHANGED = ['Soldiers', 'Allocations', 'Qm', 'Reports', 'Signatures', 'Attention', 'IssueForms'] as const;

/** A soldier and his history are gone. */
const SOLDIER_ERASED = [...SOLDIER_CHANGED, 'Movements', 'Mesakem', 'Ifsun', 'Counts'] as const;

/** Equipment moved to or from the armory shelf (אפסון). */
const IFSUN_CHANGED = [...HOLDINGS_CHANGED, 'Ifsun'] as const;

/** A company, a service period or a module changed: the columns, scopes and visible screens that follow them. */
const STRUCTURE_CHANGED = ['Allocations', 'Soldiers', 'Qm', 'Reports', 'Signatures', 'Attendance'] as const;

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const api = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithRefresh,
  // Several people work at once (the armory on one phone, אפסנאות on another): coming back to the tab or
  // regaining signal reloads what is on screen, so one person's change shows up for the others.
  refetchOnFocus: true,
  refetchOnReconnect: true,
  tagTypes: [
    'Auth',
    'Battalion',
    'Modules',
    'Slack',
    'Push',
    'Notifications',
    'Platform',
    'Signatures',
    'Soldiers',
    'Items',
    'Reports',
    'Movements',
    'Ifsun',
    'Snapshots',
    'DbBackups',
    'Counts',
    'Mesakem',
    'Attendance',
    'Users',
    'Mfa',
    'ServicePeriods',
    'Allocations',
    'IssueForms',
    'Kits',
    'Companies',
    'Qm',
    'Attention',
  ],
  endpoints: (build) => ({
    // --- auth ---
    me: build.query<{ user: AuthUser }, void>({
      query: () => '/auth/me',
      providesTags: ['Auth'],
    }),
    login: build.mutation<LoginResult, { username: string; password: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      // Only a login that created a session re-checks who is signed in. When the answer is "now enter
      // your code" there is no session yet, so the re-check 401s, the app shows a spinner, and the
      // login page is rebuilt — throwing the second step away before the person can use it.
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if ('user' in data) dispatch(api.util.invalidateTags(['Auth']));
        } catch {
          // A refused login is reported by the mutation's own error state; nothing to re-check.
        }
      },
    }),
    logout: build.mutation<{ ok: true }, void>({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      invalidatesTags: ['Auth'],
      // `invalidatesTags` alone only refetches; on a failed refetch RTK Query
      // keeps the previous successful `me` payload in `data` rather than
      // clearing it, so `App.tsx`'s `!data?.user` check never saw the logout
      // until a full page reload rebuilt the store from scratch. Wiping the
      // whole cache forces every query, `me` included, to start from nothing.
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        await queryFulfilled;
        dispatch(api.util.resetApiState());
      },
    }),

    // --- soldiers ---
    soldiers: build.query<
      Paginated<SoldierSummary>,
      {
        q?: string;
        company?: Company;
        take?: number;
        skip?: number;
        withOpenSignatures?: boolean;
        holding?: 'with' | 'without';
        incompleteOnly?: boolean;
        attachedOnly?: boolean;
        includeInactive?: boolean;
        sort?: 'name' | 'company';
      }
    >({
      query: (params) => ({ url: '/soldiers', params }),
      providesTags: ['Soldiers'],
    }),

    receiptHint: build.query<ReceiptHint, string>({
      query: (company) => ({ url: '/soldiers/receipt-hint', params: { company } }),
      providesTags: ['Soldiers'],
    }),
    soldier: build.query<SoldierDetail, string>({
      query: (id) => `/soldiers/${id}`,
      providesTags: ['Soldiers', 'Signatures'],
    }),
    updateSoldier: build.mutation<SoldierSummary, { id: string } & Partial<NewSoldier>>({
      query: ({ id, ...body }) => ({ url: `/soldiers/${id}`, method: 'PATCH', body }),
      invalidatesTags: SOLDIER_CHANGED,
    }),
    createSoldier: build.mutation<SoldierSummary, NewSoldier>({
      query: (body) => ({ url: '/soldiers', method: 'POST', body }),
      invalidatesTags: SOLDIER_CHANGED,
    }),
    /** Asked before creating, so a likely duplicate is shown rather than made. */
    checkDuplicateSoldier: build.mutation<SoldierSummary[], NewSoldier>({
      query: (body) => ({ url: '/soldiers/check-duplicates', method: 'POST', body }),
    }),
    setSoldierEnlisted: build.mutation<{ isEnlisted: boolean }, { id: string; enlisted: boolean }>({
      query: ({ id, enlisted }) => ({
        url: `/soldiers/${id}/enlistment`,
        method: 'PATCH',
        body: { enlisted },
      }),
      invalidatesTags: SOLDIER_CHANGED,
    }),
    enlistAllPreview: build.query<{ period: string | null; toEnlist: number; alreadyEnlisted: number }, void>({
      query: () => '/soldiers/enlist-all/preview',
      providesTags: ['Soldiers'],
    }),
    enlistAll: build.mutation<{ enlisted: number }, void>({
      query: () => ({ url: '/soldiers/enlist-all', method: 'POST' }),
      invalidatesTags: SOLDIER_CHANGED,
    }),
    soldierErasePreview: build.query<SoldierErasePreview, string>({
      query: (id) => `/soldiers/${id}/erase-preview`,
      keepUnusedDataFor: 0,
    }),
    eraseSoldier: build.mutation<SoldierEraseCounts, { id: string; confirm: string }>({
      query: ({ id, confirm }) => ({ url: `/soldiers/${id}/erase`, method: 'POST', body: { confirm } }),
      invalidatesTags: SOLDIER_ERASED,
    }),
    deleteSoldier: build.mutation<void, string>({
      query: (id) => ({ url: `/soldiers/${id}`, method: 'DELETE' }),
      invalidatesTags: SOLDIER_ERASED,
    }),

    // --- items ---
    items: build.query<Item[], void>({
      query: () => '/items',
      providesTags: ['Items'],
    }),
    // Every item, inactive ones too: the order screen arranges the whole list and the server refuses a partial one.
    itemsAll: build.query<Item[], void>({
      query: () => '/items?includeInactive=true',
      providesTags: ['Items'],
    }),
    reorderItems: build.mutation<{ count: number }, { ids: string[] } | { reset: true }>({
      query: (body) => ({ url: '/items/order', method: 'PUT', body }),
      // Every screen that lists items follows this order.
      invalidatesTags: CATALOG_CHANGED,
    }),
    item: build.query<ItemDetail, string>({
      query: (id) => `/items/${id}`,
      providesTags: ['Items', 'Signatures'],
    }),
    availableInstances: build.query<
      AvailableInstance[],
      { itemId: string; soldierId?: string }
    >({
      query: ({ itemId, soldierId }) => ({
        url: `/items/${itemId}/available`,
        params: soldierId ? { soldierId } : undefined,
      }),
      providesTags: ['Items', 'Signatures'],
    }),

    // --- signatures ---
    signatures: build.query<
      Paginated<Signature>,
      {
        q?: string;
        company?: Company;
        itemId?: string;
        soldierId?: string;
        includeReturned?: boolean;
        take?: number;
        skip?: number;
      }
    >({
      query: (params) => ({ url: '/signatures', params }),
      providesTags: ['Signatures'],
    }),
    signatureHolders: build.query<
      Paginated<SignatureHolder>,
      {
        q?: string;
        company?: Company;
        itemId?: string;
        /** Comma-separated item ids; with `match` 'all' a soldier must hold each of them. */
        itemIds?: string;
        match?: 'any' | 'all';
        take?: number;
        skip?: number;
      }
    >({
      query: (params) => ({ url: '/signatures/holders', params }),
      providesTags: ['Signatures'],
    }),
    issueItem: build.mutation<
      Signature,
      {
        soldierId: string;
        itemId: string;
        serial?: string;
        quantity?: number;
        receiptNo?: string;
        notes?: string;
      }
    >({
      query: (body) => ({ url: '/signatures/issue', method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),
    ifsun: build.query<
      Paginated<IfsunRecord>,
      { status?: IfsunStatus | 'ALL'; q?: string; from?: string; to?: string; take?: number; skip?: number }
    >({
      query: (params) => ({ url: '/ifsun', params }),
      providesTags: ['Ifsun'],
    }),
    storeItem: build.mutation<
      IfsunRecord,
      { signatureId: string; signatureImage: string; signerName?: string; quantity?: number; notes?: string }
    >({
      query: (body) => ({ url: '/ifsun', method: 'POST', body }),
      invalidatesTags: IFSUN_CHANGED,
    }),
    ifsunRecord: build.query<IfsunRecord, string>({
      query: (id) => `/ifsun/${id}`,
      providesTags: ['Ifsun'],
    }),
    collectStored: build.mutation<IfsunRecord, { id: string; signatureImage: string; signerName?: string; notes?: string }>({
      query: ({ id, ...body }) => ({ url: `/ifsun/${id}/collect`, method: 'POST', body }),
      invalidatesTags: IFSUN_CHANGED,
    }),
    creditStored: build.mutation<IfsunRecord, { id: string; notes?: string }>({
      query: ({ id, ...body }) => ({ url: `/ifsun/${id}/credit`, method: 'POST', body }),
      invalidatesTags: IFSUN_CHANGED,
    }),
    issueFormsCompanySummary: build.query<{ soldiers: number; forms: number; withoutForm: number }, string>({
      query: (company) => `/issue-forms/company-print/summary?company=${encodeURIComponent(company)}`,
      providesTags: ['Signatures'],
    }),
    returnAllOfSoldier: build.mutation<{ returned: number }, { soldierId: string; qmOverrideReason?: string; includeStored?: boolean }>({
      query: ({ soldierId, ...body }) => ({ url: `/signatures/soldier/${soldierId}/return-all`, method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),
    returnMany: build.mutation<{ returned: number }, { lines: { id: string; quantity?: number }[]; notes?: string; qmOverrideReason?: string }>({
      query: (body) => ({ url: '/signatures/return-many', method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),
    returnItem: build.mutation<Signature, { id: string; quantity?: number; notes?: string; qmOverrideReason?: string; includeStored?: boolean }>({
      query: ({ id, ...body }) => ({ url: `/signatures/${id}/return`, method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),

    // --- reports ---
    summary: build.query<SummaryRow[], void>({
      query: () => '/reports/summary',
      providesTags: ['Reports'],
    }),

    // --- מסכם (editable daily armory headcount) ---
    mesakemSheet: build.query<MesakemSheet, { date: string }>({
      query: ({ date }) => ({ url: '/mesakem/sheet', params: { date } }),
      providesTags: ['Mesakem'],
    }),
    saveMesakem: build.mutation<
      { saved: number; reopened: number },
      {
        sessionDate: string;
        lines: { itemId: string; nashkiyaQty: number }[];
        correctionReason?: string;
      }
    >({
      query: (body) => ({ url: '/mesakem', method: 'POST', body }),
      invalidatesTags: ['Mesakem', 'Reports', 'Counts'],
    }),
    mesakemHistory: build.query<MesakemHistoryEntry[], void>({
      query: () => '/mesakem/history',
      providesTags: ['Mesakem'],
    }),
    mesakemSnapshot: build.query<MesakemSnapshot, string>({
      query: (id) => `/mesakem/history/${id}`,
    }),
    finishMesakemDay: build.mutation<{ sent: boolean; error?: string }, { sessionDate: string }>({
      query: (body) => ({ url: '/mesakem/finish-day', method: 'POST', body }),
      invalidatesTags: ['Mesakem', 'Reports'],
    }),
    companyMatrix: build.query<MatrixRow[], void>({
      query: () => '/reports/companies',
      providesTags: ['Reports'],
    }),

    // --- movements ---
    movements: build.query<
      Paginated<MovementRow>,
      {
        q?: string;
        action?: MovementAction;
        company?: Company;
        soldierId?: string;
        itemId?: string;
        from?: string;
        to?: string;
        take?: number;
        skip?: number;
      }
    >({
      query: (params) => ({ url: '/movements', params }),
      providesTags: ['Movements'],
    }),

    // --- snapshots ---
    snapshots: build.query<Snapshot[], void>({
      query: () => '/snapshots',
      providesTags: ['Snapshots'],
    }),
    deleteSnapshot: build.mutation<{ id: string }, string>({
      query: (id) => ({ url: `/snapshots/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Snapshots'],
    }),
    createSnapshot: build.mutation<{ id: string }, void>({
      query: () => ({ url: '/snapshots', method: 'POST' }),
      invalidatesTags: ['Snapshots'],
    }),
    sendSnapshotToSlack: build.mutation<{ sent: boolean; error?: string }, string>({
      query: (id) => ({ url: `/snapshots/${id}/send-to-slack`, method: 'POST' }),
      invalidatesTags: ['Snapshots'],
    }),

    // --- db backups (full pg_dump, separate from the xlsx snapshots above) ---
    dbBackups: build.query<DbBackup[], void>({
      query: () => '/db-backups',
      providesTags: ['DbBackups'],
    }),
    deleteDbBackup: build.mutation<{ id: string }, string>({
      query: (id) => ({ url: `/db-backups/${id}`, method: 'DELETE' }),
      invalidatesTags: ['DbBackups'],
    }),
    createDbBackup: build.mutation<{ id: string }, void>({
      query: () => ({ url: '/db-backups', method: 'POST' }),
      invalidatesTags: ['DbBackups'],
    }),
    sendDbBackupToSlack: build.mutation<{ sent: boolean; error?: string }, string>({
      query: (id) => ({ url: `/db-backups/${id}/send-to-slack`, method: 'POST' }),
      invalidatesTags: ['DbBackups'],
    }),

    // --- counts (ספירת נשקיה) ---
    countSheet: build.query<CountSheet, { date: string; shift: CountShift }>({
      query: (params) => ({ url: '/counts/sheet', params }),
      providesTags: ['Counts'],
    }),
    saveCount: build.mutation<
      { id: string },
      {
        sessionDate: string;
        shift: CountShift;
        responsibleName?: string;
        responsiblePn?: string;
        responsibleRank?: string;
        responsibleSignatureImage?: string;
        officerName?: string;
        officerPn?: string;
        officerRank?: string;
        officerSignatureImage?: string;
      }
    >({
      query: (body) => ({ url: '/counts', method: 'POST', body }),
      invalidatesTags: ['Counts', 'Reports', 'Mesakem'],
    }),
    closeCount: build.mutation<{ id: string; isClosed: boolean }, string>({
      query: (id) => ({ url: `/counts/${id}/close`, method: 'POST' }),
      invalidatesTags: ['Counts', 'Reports', 'Mesakem'],
    }),
    deleteCount: build.mutation<{ id: string }, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/counts/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: ['Counts', 'Reports', 'Mesakem'],
    }),
    reopenCount: build.mutation<{ id: string; isClosed: boolean }, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/counts/${id}/reopen`, method: 'POST', body: { reason } }),
      invalidatesTags: ['Counts', 'Reports', 'Mesakem'],
    }),

    // --- catalog management ---
    createItem: build.mutation<
      Item,
      {
        name: string;
        category: ItemCategory;
        isSerialized: boolean;
        inSummary?: boolean;
        authorizedQty: number;
        yamahQty?: number;
        repairQty?: number;
        aliases?: string[];
      }
    >({
      query: (body) => ({ url: '/items', method: 'POST', body }),
      invalidatesTags: CATALOG_CHANGED,
    }),
    updateItem: build.mutation<Item, { id: string } & Partial<Item>>({
      query: ({ id, ...body }) => ({ url: `/items/${id}`, method: 'PATCH', body }),
      // 'Signatures': holders carry their items, so a changed "אפשר לאפסן" must reach the אפסון picker without a reload.
      invalidatesTags: CATALOG_CHANGED,
    }),
    deletionCheck: build.query<DeletionCheck, string>({
      query: (id) => `/items/${id}/deletion-check`,
    }),
    deleteItem: build.mutation<{ deleted: true }, string>({
      query: (id) => ({ url: `/items/${id}`, method: 'DELETE' }),
      invalidatesTags: CATALOG_CHANGED,
    }),
    // --- this battalion's Slack channels ---
    slack: build.query<SlackOverview, void>({
      query: () => '/slack',
      providesTags: ['Slack'],
    }),
    setSlackChannel: build.mutation<SlackOverview, { kind: string; channelId: string | null }>({
      query: ({ kind, channelId }) => ({ url: `/slack/${kind}`, method: 'PUT', body: { channelId } }),
      invalidatesTags: ['Slack'],
    }),
    // --- push notifications: this user's devices ---
    pushStatus: build.query<PushStatus, void>({
      query: () => '/push',
      providesTags: ['Push'],
    }),
    subscribePush: build.mutation<void, PushSubscriptionBody>({
      query: (body) => ({ url: '/push/subscriptions', method: 'POST', body }),
      invalidatesTags: ['Push'],
    }),
    unsubscribePush: build.mutation<void, string>({
      query: (endpoint) => ({ url: '/push/subscriptions', method: 'DELETE', body: { endpoint } }),
      invalidatesTags: ['Push'],
    }),
    sendTestPush: build.mutation<PushSendOutcome, void>({
      query: () => ({ url: '/push/test', method: 'POST' }),
      invalidatesTags: ['Push'],
    }),
    // --- the bell: this user's notifications ---
    notifications: build.query<NotificationsList, void>({
      query: () => '/notifications',
      providesTags: ['Notifications'],
    }),
    markNotificationRead: build.mutation<void, string>({
      query: (id) => ({ url: `/notifications/${id}/read`, method: 'POST' }),
      invalidatesTags: ['Notifications'],
    }),
    markAllNotificationsRead: build.mutation<void, void>({
      query: () => ({ url: '/notifications/read-all', method: 'POST' }),
      invalidatesTags: ['Notifications'],
    }),
    // --- optional modules ---
    modules: build.query<ModulesInfo, void>({
      query: () => '/modules',
      providesTags: ['Modules'],
    }),
    setModule: build.mutation<ModulesInfo, { id: string; enabled: boolean }>({
      query: ({ id, enabled }) => ({ url: `/modules/${id}`, method: 'PUT', body: { enabled } }),
      invalidatesTags: ['Modules', 'Auth', 'Kits', ...STRUCTURE_CHANGED],
    }),
    // --- the battalion's own identity ---
    battalion: build.query<BattalionInfo, void>({
      query: () => '/battalion',
      providesTags: ['Battalion'],
    }),
    // The image goes up as itself, not wrapped in JSON: the browser sends the file's own type and bytes.
    setBattalionLogo: build.mutation<BattalionInfo, File>({
      query: (file) => ({ url: '/battalion/logo', method: 'PUT', body: file }),
      invalidatesTags: ['Battalion'],
    }),
    clearBattalionLogo: build.mutation<BattalionInfo, void>({
      query: () => ({ url: '/battalion/logo', method: 'DELETE' }),
      invalidatesTags: ['Battalion'],
    }),
    // --- the platform operator: battalions, and acting inside one ---
    platformBattalions: build.query<PlatformBattalion[], void>({
      query: () => '/platform/battalions',
      providesTags: ['Platform'],
    }),
    createBattalion: build.mutation<CreatedBattalion, NewBattalionInput>({
      query: (body) => ({ url: '/platform/battalions', method: 'POST', body }),
      invalidatesTags: ['Platform'],
    }),
    addBattalionAdmin: build.mutation<
      { admin: { id: string; username: string }; setup: SetupLink },
      { id: string; adminUsername: string; adminDisplayName: string }
    >({
      query: ({ id, ...body }) => ({ url: `/platform/battalions/${id}/admin`, method: 'POST', body }),
      invalidatesTags: ['Platform'],
    }),
    renameBattalion: build.mutation<PlatformBattalion, { id: string; name: string }>({
      query: ({ id, name }) => ({ url: `/platform/battalions/${id}`, method: 'PATCH', body: { name } }),
      invalidatesTags: ['Platform', 'Battalion'],
    }),
    // Nothing is invalidated: the caller reloads the app, so no screen can keep another battalion's data in memory.
    actAs: build.mutation<{ user: AuthUser }, string>({
      query: (battalionId) => ({ url: '/platform/act-as', method: 'POST', body: { battalionId } }),
    }),
    // --- companies ---
    companies: build.query<CompanyInfo[], void>({
      query: () => '/companies',
      providesTags: ['Companies'],
    }),
    createCompany: build.mutation<CompanyInfo, { name: string }>({
      query: (body) => ({ url: '/companies', method: 'POST', body }),
      invalidatesTags: ['Companies', 'Allocations', 'Qm', 'Soldiers'],
    }),
    updateCompany: build.mutation<
      CompanyInfo,
      { id: string; name?: string; sortOrder?: number; isActive?: boolean }
    >({
      query: ({ id, ...body }) => ({ url: `/companies/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Companies', ...STRUCTURE_CHANGED],
    }),
    qmItems: build.query<QmItem[], { includeInactive?: boolean } | void>({
      query: (args) => `/quartermaster/items${args && args.includeInactive ? '?includeInactive=true' : ''}`,
      providesTags: ['Qm'],
    }),
    createQmItem: build.mutation<
      QmItem,
      { name: string; unitOfMeasure?: string; showInGrid?: boolean; openingQty?: number }
    >({
      query: (body) => ({ url: '/quartermaster/items', method: 'POST', body }),
      invalidatesTags: ['Qm'],
    }),
    updateQmItem: build.mutation<
      QmItem,
      { id: string; name?: string; unitOfMeasure?: string; showInGrid?: boolean; isActive?: boolean }
    >({
      query: ({ id, ...body }) => ({ url: `/quartermaster/items/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Qm'],
    }),
    qmIntake: build.mutation<QmItem, { id: string; quantity: number; note?: string }>({
      query: ({ id, ...body }) => ({ url: `/quartermaster/items/${id}/intake`, method: 'POST', body }),
      invalidatesTags: ['Qm'],
    }),
    qmWriteOff: build.mutation<QmItem, { id: string; quantity: number; reason: string }>({
      query: ({ id, ...body }) => ({ url: `/quartermaster/items/${id}/write-off`, method: 'POST', body }),
      invalidatesTags: ['Qm'],
    }),
    qmSoldierState: build.query<QmSoldierState, string>({
      query: (soldierId) => `/quartermaster/soldiers/${soldierId}/state`,
      providesTags: ['Qm'],
    }),
    createQmForm: build.mutation<
      QmForm,
      {
        soldierId: string;
        lines: { itemId: string; quantity: number; lineNotes?: string }[];
        /** Only a form that hands equipment over is signed; a return is not. */
        signatureImage?: string;
        receiptNo?: string;
        notes?: string;
        /** The soldier holds more than the books say: raise מצבה by the shortfall (the screen warned first). */
        raiseStock?: boolean;
      }
    >({
      query: (body) => ({ url: '/quartermaster/forms', method: 'POST', body }),
      invalidatesTags: ['Qm', 'Soldiers'],
    }),
    qmForms: build.query<{ rows: QmFormSummary[]; total: number }, string>({
      query: (soldierId) => `/quartermaster/forms?soldierId=${soldierId}&take=20`,
      providesTags: ['Qm'],
    }),
    qmLog: build.query<
      { rows: QmLogRow[]; total: number },
      { q?: string; kind?: QmMovementKind; company?: Company; from?: string; to?: string; take?: number }
    >({
      query: (params) => ({ url: '/quartermaster/log', params }),
      providesTags: ['Qm'],
    }),
    openHoldings: build.query<OpenHoldingsReport, { world: OpenHoldingsWorld; company: string }>({
      query: ({ world, company }) => ({ url: `/reports/open-holdings/${world}`, params: company ? { company } : {} }),
      // Holdings move with every issue, return, אפסון and form, so any of those refreshes the screen.
      providesTags: ['Signatures', 'Qm', 'Ifsun', 'Soldiers'],
    }),
    qmSummary: build.query<QmSummary, void>({
      query: () => '/quartermaster/summary',
      providesTags: ['Qm'],
    }),
    saveQmCount: build.mutation<QmCount, { lines: { itemId: string; counted: number; note?: string }[]; notes?: string }>({
      query: (body) => ({ url: '/quartermaster/counts', method: 'POST', body }),
      invalidatesTags: ['Qm'],
    }),
    qmCounts: build.query<{ total: number; rows: QmCountListRow[] }, void>({
      query: () => '/quartermaster/counts?take=30',
      providesTags: ['Qm'],
    }),
    qmCount: build.query<QmCount, string>({
      query: (id) => `/quartermaster/counts/${id}`,
      providesTags: ['Qm'],
    }),
    // The workbook goes as the raw body, not as a form: the server reads it with its own parser (see `useBodyParsers`).
    // `createMissing` is sent with the preview and again with the commit, so what is created is what was shown.
    qmImportPreview: build.mutation<{ plan: QmImportPlan }, { file: File; createMissing: boolean; createSoldiers: boolean }>({
      query: ({ file, createMissing, createSoldiers }) => ({ url: `/quartermaster/import?createMissing=${createMissing}&createSoldiers=${createSoldiers}`, method: 'POST', body: file, headers: { 'Content-Type': XLSX_TYPE } }),
    }),
    qmImportCommit: build.mutation<{ plan: QmImportPlan; result: QmImportResult }, { file: File; createMissing: boolean; createSoldiers: boolean }>({
      query: ({ file, createMissing, createSoldiers }) => ({ url: `/quartermaster/import?commit=true&createMissing=${createMissing}&createSoldiers=${createSoldiers}`, method: 'POST', body: file, headers: { 'Content-Type': XLSX_TYPE } }),
      invalidatesTags: ['Qm', 'Soldiers', 'Allocations'],
    }),
    // Same raw-body upload as the אפסנאות import. The commit carries the preview's fingerprint: the server refuses it if
    // what the armory holds changed since, so what is applied is exactly what was shown.
    armoryImportPreview: build.mutation<{ plan: ArmoryImportPlan; fingerprint: string }, { file: File; createSoldiers: boolean }>({
      query: ({ file, createSoldiers }) => ({ url: `/armory-import?createSoldiers=${createSoldiers}`, method: 'POST', body: file, headers: { 'Content-Type': XLSX_TYPE } }),
    }),
    armoryImportCommit: build.mutation<{ plan: ArmoryImportPlan; result: ArmoryImportResult }, { file: File; createSoldiers: boolean; fingerprint: string; confirm?: string }>({
      query: ({ file, createSoldiers, fingerprint, confirm }) => ({
        url: `/armory-import?commit=true&createSoldiers=${createSoldiers}&fingerprint=${fingerprint}${confirm ? `&confirm=${encodeURIComponent(confirm)}` : ''}`,
        method: 'POST',
        body: file,
        headers: { 'Content-Type': XLSX_TYPE },
      }),
      invalidatesTags: [...IFSUN_CHANGED, 'Companies'],
    }),
    attention: build.query<AttentionList, void>({
      query: () => '/attention',
      providesTags: ['Attention'],
    }),
    // Each fix changes what is held, so the lists that show holdings refresh with it.
    attentionSetSerial: build.mutation<{ ok: true }, { signatureId: string; serial: string }>({
      query: (body) => ({ url: '/attention/serial', method: 'POST', body }),
      invalidatesTags: ['Attention', 'Signatures', 'Items', 'Reports', 'Movements', 'Mesakem'],
    }),
    attentionAssign: build.mutation<{ ok: true }, { issueId: string; itemId: string; serial?: string }>({
      query: ({ issueId, ...body }) => ({ url: `/attention/issues/${issueId}/assign`, method: 'POST', body }),
      invalidatesTags: [...HOLDINGS_CHANGED],
    }),
    attentionDismiss: build.mutation<{ ok: true }, { issueId: string; note?: string }>({
      query: ({ issueId, ...body }) => ({ url: `/attention/issues/${issueId}/dismiss`, method: 'POST', body }),
      invalidatesTags: ['Attention', 'IssueForms'],
    }),
    attentionStockSerial: build.mutation<{ ok: true }, { itemId: string; serial: string }>({
      query: (body) => ({ url: '/attention/stock/serial', method: 'POST', body }),
      invalidatesTags: [...STOCK_CHANGED],
    }),
    attentionStockCount: build.mutation<{ counted: number }, { itemId: string }>({
      query: (body) => ({ url: '/attention/stock/count-registered', method: 'POST', body }),
      invalidatesTags: [...STOCK_CHANGED],
    }),
    attentionStockAlign: build.mutation<{ authorized: number }, { itemId: string }>({
      query: (body) => ({ url: '/attention/stock/align', method: 'POST', body }),
      invalidatesTags: [...STOCK_CHANGED],
    }),
    attentionResolveConflict: build.mutation<{ ok: true }, { itemId: string; serial: string; soldierId?: string }>({
      query: (body) => ({ url: '/attention/conflicts/resolve', method: 'POST', body }),
      invalidatesTags: [...HOLDINGS_CHANGED],
    }),
    qmResetPreview: build.query<QmResetCounts, void>({
      query: () => '/quartermaster/reset',
      providesTags: ['Qm'],
    }),
    qmReset: build.mutation<Record<string, number>, { confirm: string }>({
      query: (body) => ({ url: '/quartermaster/reset', method: 'POST', body }),
      invalidatesTags: ['Qm', 'Soldiers'],
    }),
    /** `''` is every company at once. */
    qmGrid: build.query<QmGrid, string>({
      query: (company) => `/quartermaster/grid?company=${encodeURIComponent(company)}`,
      providesTags: ['Qm'],
    }),
    qmFormsCompanySummary: build.query<{ soldiers: number; forms: number; withoutForm: number }, string>({
      query: (company) => `/quartermaster/forms/company-print/summary?company=${encodeURIComponent(company)}`,
      providesTags: ['Qm'],
    }),
    qmRasaps: build.query<QmRasapCompany[], void>({
      query: () => '/quartermaster/rasaps',
      providesTags: ['Qm'],
    }),
    addQmRasap: build.mutation<{ company: string; soldierId: string }, { company: string; soldierId: string }>({
      query: ({ company, soldierId }) => ({ url: `/quartermaster/rasaps/${encodeURIComponent(company)}`, method: 'POST', body: { soldierId } }),
      invalidatesTags: ['Qm'],
    }),
    removeQmRasap: build.mutation<{ company: string; soldierId: string }, { company: string; soldierId: string }>({
      query: ({ company, soldierId }) => ({ url: `/quartermaster/rasaps/${encodeURIComponent(company)}/${soldierId}`, method: 'DELETE' }),
      invalidatesTags: ['Qm'],
    }),
    qmMovements: build.query<QmMovement[], string>({
      query: (itemId) => `/quartermaster/movements?itemId=${itemId}&take=100`,
      providesTags: ['Qm'],
    }),
    itemKits: build.query<ItemKitSummary[], void>({
      query: () => '/item-kits',
      providesTags: ['Kits'],
    }),
    itemKit: build.query<ItemKitDetail, string>({
      query: (baseItemId) => `/item-kits/${baseItemId}`,
      providesTags: ['Kits'],
    }),
    itemKitHistory: build.query<ItemKitChange[], string>({
      query: (baseItemId) => `/item-kits/${baseItemId}/history`,
      providesTags: ['Kits'],
    }),
    saveItemKit: build.mutation<
      ItemKitDetail,
      { baseItemId: string; lines: { itemId: string; quantity: number }[] }
    >({
      query: ({ baseItemId, lines }) => ({ url: `/item-kits/${baseItemId}`, method: 'PUT', body: { lines } }),
      invalidatesTags: ['Kits'],
    }),
    addInstance: build.mutation<ItemInstance, { itemId: string; serial: string }>({
      query: ({ itemId, serial }) => ({
        url: `/items/${itemId}/instances`,
        method: 'POST',
        body: { serial },
      }),
      invalidatesTags: STOCK_CHANGED,
    }),
    removeInstance: build.mutation<{ removed: true }, string>({
      query: (instanceId) => ({ url: `/items/instances/${instanceId}`, method: 'DELETE' }),
      invalidatesTags: STOCK_CHANGED,
    }),
    setInstanceStock: build.mutation<{ inStock: boolean }, { instanceId: string; inStock: boolean }>({
      query: ({ instanceId, inStock }) => ({ url: `/items/instances/${instanceId}/stock`, method: 'PATCH', body: { inStock } }),
      invalidatesTags: STOCK_CHANGED,
    }),
    setInstanceStatus: build.mutation<
      ItemInstance,
      { instanceId: string; status: InstanceStatus; notes?: string }
    >({
      query: ({ instanceId, ...body }) => ({
        url: `/items/instances/${instanceId}/status`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: STOCK_CHANGED,
    }),

    replaceRepaired: build.mutation<
      { id: string },
      { itemId: string; oldSerial?: string; newSerial: string; notes?: string }
    >({
      query: ({ itemId, ...body }) => ({ url: `/items/${itemId}/replace-repaired`, method: 'POST', body }),
      invalidatesTags: [...STOCK_CHANGED, 'Movements'],
    }),

    // --- attendance (ימי יציאה) ---
    week: build.query<Week, string>({
      query: (date) => ({ url: '/attendance/week', params: { date } }),
      providesTags: ['Attendance'],
    }),
    recentCounts: build.query<RecentCountSession[], void>({
      query: () => '/counts/recent',
      providesTags: ['Counts'],
    }),
    teamMembers: build.query<TeamMember[], void>({
      query: () => '/attendance/members',
      providesTags: ['Attendance'],
    }),
    setAttendance: build.mutation<
      { saved: number },
      { cells: { teamMemberId: string; date: string; status: string | null; note?: string }[] }
    >({
      query: (body) => ({ url: '/attendance/cells', method: 'POST', body }),
      invalidatesTags: ['Attendance'],
    }),
    deleteTeamMember: build.mutation<{ deleted: true }, string>({
      query: (id) => ({ url: `/attendance/members/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Attendance'],
    }),
    sendAttendanceWeek: build.mutation<{ sent: boolean; error?: string; weekStart: string }, { date: string }>({
      query: (body) => ({ url: '/attendance/send-week', method: 'POST', body }),
    }),
    createTeamMember: build.mutation<
      TeamMember,
      { nickname: string; gender: 'M' | 'F'; fullName?: string }
    >({
      query: (body) => ({ url: '/attendance/members', method: 'POST', body }),
      invalidatesTags: ['Attendance'],
    }),

    // --- authenticator app: step 2 of signing in (public, with the step token) ---
    mfaVerify: build.mutation<{ user: AuthUser }, { mfaToken: string; code: string }>({
      query: (body) => ({ url: '/auth/mfa/verify', method: 'POST', body }),
      // Success only. `invalidatesTags` also fires for a REFUSED mutation, so a wrong code re-checked who is
      // signed in (a 401), the app showed a spinner and rebuilt the login page, and the person was thrown back
      // to the password form with no message. Same trap as `login` above.
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
          dispatch(api.util.invalidateTags(['Auth']));
        } catch {
          // The wrong-code message comes from the mutation's own error state.
        }
      },
    }),
    mfaEnrolStart: build.mutation<MfaEnrolStart, { mfaToken: string }>({
      query: (body) => ({ url: '/auth/mfa/enrol/start', method: 'POST', body }),
    }),
    // Deliberately no `invalidatesTags: ['Auth']`: the person is signed in by this call, but must first
    // see and save their backup codes. Leaving the page (a reload) is what starts the app.
    mfaEnrolConfirm: build.mutation<{ user: AuthUser; backupCodes: string[] }, { mfaToken: string; code: string }>({
      query: (body) => ({ url: '/auth/mfa/enrol/confirm', method: 'POST', body }),
    }),

    // --- authenticator app: the signed-in person's own settings, and the super-admin switch ---
    mfaStatus: build.query<MfaStatus, void>({
      query: () => '/auth/mfa',
      providesTags: ['Mfa'],
    }),
    mfaSetupStart: build.mutation<MfaEnrolStart, void>({
      query: () => ({ url: '/auth/mfa/setup/start', method: 'POST' }),
    }),
    mfaSetupConfirm: build.mutation<{ backupCodes: string[] }, { code: string }>({
      query: (body) => ({ url: '/auth/mfa/setup/confirm', method: 'POST', body }),
      invalidatesTags: ['Mfa', 'Users'],
    }),
    mfaBackupCodes: build.mutation<{ backupCodes: string[] }, { password: string }>({
      query: (body) => ({ url: '/auth/mfa/backup-codes', method: 'POST', body }),
      invalidatesTags: ['Mfa'],
    }),
    mfaDisable: build.mutation<void, { password: string }>({
      query: (body) => ({ url: '/auth/mfa/disable', method: 'POST', body }),
      invalidatesTags: ['Mfa', 'Users'],
    }),
    mfaOverview: build.query<MfaOverview, void>({
      query: () => '/auth/mfa/overview',
      providesTags: ['Mfa', 'Users'],
    }),
    setMfaEnforced: build.mutation<void, { enforced: boolean }>({
      query: (body) => ({ url: '/auth/mfa/enforcement', method: 'PUT', body }),
      invalidatesTags: ['Mfa', 'Users'],
    }),
    resetUserMfa: build.mutation<void, string>({
      query: (id) => ({ url: `/users/${id}/mfa-reset`, method: 'POST' }),
      invalidatesTags: ['Users'],
    }),

    // --- users ---
    users: build.query<PublicUser[], void>({
      query: () => '/users',
      providesTags: ['Users'],
    }),
    createUser: build.mutation<
      PublicUser & { setup: SetupLink },
      {
        username: string;
        displayName: string;
        role: string;
        companyScope?: Company;
        armoryAccess?: boolean;
        quartermasterAccess?: boolean;
      }
    >({
      query: (body) => ({ url: '/users', method: 'POST', body }),
      invalidatesTags: ['Users'],
    }),
    updateUser: build.mutation<
      PublicUser,
      {
        id: string;
        displayName?: string;
        role?: string;
        companyScope?: Company | null;
        isActive?: boolean;
        isSuperAdmin?: boolean;
        mfaExempt?: boolean;
        armoryAccess?: boolean;
        quartermasterAccess?: boolean;
      }
    >({
      query: ({ id, ...body }) => ({ url: `/users/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Users', 'Auth'],
    }),
    // A forgotten password or a lost device: a fresh one-time link. Ends the person's sessions now.
    issueSetupLink: build.mutation<SetupLink, string>({
      query: (id) => ({ url: `/users/${id}/setup-link`, method: 'POST' }),
      invalidatesTags: ['Users'],
    }),
    securityEvents: build.query<SecurityEventRow[], string>({
      query: (id) => `/users/${id}/security-events?take=50`,
    }),
    // The public setup page: who the link is for, then the person's own choice of password.
    setupInfo: build.query<{ username: string; displayName: string; kind: 'INVITE' | 'RESET' }, string>({
      query: (token) => `/auth/setup/${encodeURIComponent(token)}`,
    }),
    completeSetup: build.mutation<LoginResult, { token: string; password: string }>({
      query: ({ token, ...body }) => ({ url: `/auth/setup/${encodeURIComponent(token)}`, method: 'POST', body }),
      // Same rule as `login`: only a finished sign-in re-checks the session.
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if ('user' in data) dispatch(api.util.invalidateTags(['Auth']));
        } catch {
          // A refused login is reported by the mutation's own error state; nothing to re-check.
        }
      },
    }),
    unlockUser: build.mutation<void, string>({
      query: (id) => ({ url: `/users/${id}/unlock`, method: 'POST' }),
      invalidatesTags: ['Users'],
    }),
    deleteUser: build.mutation<void, string>({
      query: (id) => ({ url: `/users/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Users'],
    }),

    // --- תקופת שרות: הקצאות ---
    servicePeriods: build.query<ServicePeriod[], void>({
      query: () => '/service-periods',
      providesTags: ['ServicePeriods'],
    }),
    activeServicePeriod: build.query<ServicePeriod | null, void>({
      query: () => '/service-periods/active',
      providesTags: ['ServicePeriods'],
    }),
    createServicePeriod: build.mutation<ServicePeriod, NewServicePeriod>({
      query: (body) => ({ url: '/service-periods', method: 'POST', body }),
      invalidatesTags: ['ServicePeriods', ...STRUCTURE_CHANGED],
    }),
    updateServicePeriod: build.mutation<ServicePeriod, { id: string } & Partial<NewServicePeriod & { status: string }>>({
      query: ({ id, ...body }) => ({ url: `/service-periods/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['ServicePeriods', ...STRUCTURE_CHANGED],
    }),

    companyAllocations: build.query<CompanyAllocationRow[], string>({
      query: (servicePeriodId) => `/service-periods/${servicePeriodId}/company-allocations`,
      providesTags: ['Allocations'],
    }),
    setCompanyAllocation: build.mutation<
      { id: string; quantity: number },
      { servicePeriodId: string; itemId: string; company: Company; quantity: number }
    >({
      query: ({ servicePeriodId, ...body }) => ({
        url: `/service-periods/${servicePeriodId}/company-allocations`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Allocations'],
    }),
    addGridItem: build.mutation<void, { servicePeriodId: string; itemId: string }>({
      query: ({ servicePeriodId, itemId }) => ({
        url: `/service-periods/${servicePeriodId}/company-allocations/items`,
        method: 'POST',
        body: { itemId },
      }),
      invalidatesTags: ['Allocations'],
    }),
    removeGridItem: build.mutation<void, { servicePeriodId: string; itemId: string }>({
      query: ({ servicePeriodId, itemId }) => ({
        url: `/service-periods/${servicePeriodId}/company-allocations/items/${itemId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Allocations'],
    }),
    setOnHandOverride: build.mutation<
      { onHand: number; onHandOverride: number | null },
      { servicePeriodId: string; itemId: string; onHand: number | null }
    >({
      query: ({ servicePeriodId, ...body }) => ({
        url: `/service-periods/${servicePeriodId}/on-hand-override`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Allocations'],
    }),

    // --- soldier allocations (סגן מפקד פלוגה) ---
    soldierAllocations: build.query<SoldierAllocationRow[], { servicePeriodId: string; company?: Company }>({
      query: ({ servicePeriodId, company }) => ({
        url: `/service-periods/${servicePeriodId}/soldier-allocations`,
        params: company ? { company } : undefined,
      }),
      providesTags: ['Allocations'],
    }),
    companySoldiers: build.query<CompanySoldierRef[], { servicePeriodId: string; company?: Company }>({
      query: ({ servicePeriodId, company }) => ({
        url: `/service-periods/${servicePeriodId}/soldier-allocations/soldiers`,
        params: company ? { company } : undefined,
      }),
      providesTags: ['Soldiers'],
    }),
    setSoldierAllocation: build.mutation<
      { id: string; quantity: number },
      { servicePeriodId: string; itemId: string; soldierId: string; quantity: number }
    >({
      query: ({ servicePeriodId, ...body }) => ({
        url: `/service-periods/${servicePeriodId}/soldier-allocations`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Allocations'],
    }),

    // What always goes out with an item added to the basket: its kit (ערכות), nested kits included.
    issueBundle: build.query<IssueBundleLine[], string>({
      query: (itemName) => ({ url: '/issue-bundle', params: { itemName } }),
      providesTags: ['Kits'],
    }),

    // Everything this soldier is entitled to this period — drives the
    // pre-populated pick-list at the top of the ניפוק basket step.
    soldierEntitlement: build.query<IssueBundleLine[], string>({
      query: (soldierId) => `/soldiers/${soldierId}/entitlement`,
      providesTags: ['Allocations'],
    }),

    issueForms: build.query<Paginated<IssueFormSummary>, { soldierId?: string; take?: number; skip?: number }>({
      query: (params) => ({ url: '/issue-forms', params }),
      providesTags: ['IssueForms'],
    }),
    issueForm: build.query<IssueForm, string>({
      query: (id) => `/issue-forms/${id}`,
      providesTags: ['IssueForms'],
    }),
    /** A whole handover against one signature — everything the 1008 covers. */
    createIssueForm: build.mutation<IssueForm, NewIssueForm>({
      query: (body) => ({ url: '/issue-forms', method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),
    /** Header-only edit (מס קבלה / הערות) — never the lines, soldier, or
     *  signature, since those are what was actually signed. */
    updateIssueForm: build.mutation<IssueForm, { id: string; receiptNo?: string; notes?: string }>({
      query: ({ id, ...body }) => ({ url: `/issue-forms/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['IssueForms', 'Soldiers', 'Signatures'],
    }),
    /** A real change to a signed form's items/serials/quantities — returns
     *  whatever the new lines no longer cover and signs a brand new 1008. */
    reissueIssueForm: build.mutation<IssueForm, { id: string } & NewIssueForm>({
      query: ({ id, ...body }) => ({ url: `/issue-forms/${id}/reissue`, method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),

    /** The same edit for a soldier whose equipment was recorded without any 1008: signs his first form. */
    reissueWithoutForm: build.mutation<IssueForm, NewIssueForm>({
      query: (body) => ({ url: `/issue-forms/soldier/${body.soldierId}/reissue`, method: 'POST', body }),
      invalidatesTags: HOLDINGS_CHANGED,
    }),

    // --- קליטת ציוד ---
    submitIntake: build.mutation<IntakeResult, NewIntake>({
      query: (body) => ({ url: '/intake', method: 'POST', body }),
      invalidatesTags: STOCK_CHANGED,
    }),
    // A read, so it is a mutation only because it carries a body.
    checkIntake: build.mutation<IntakeDuplicate[], NewIntake>({
      query: (body) => ({ url: '/intake/check', method: 'POST', body }),
    }),
    // Tagged 'Items' so every stock change (a מסד counted in, sent to repair) refreshes an open report.
    intakeRecords: build.query<IntakeRecord[], { from: string; to: string; kind?: IntakeRecordKind }>({
      query: (params) => ({ url: '/intake/records', params }),
      providesTags: ['Items'],
    }),
  }),
});

export const {
  useMeQuery,
  useLoginMutation,
  useLogoutMutation,
  useSoldiersQuery,
  useItemsQuery,
  useItemsAllQuery,
  useReorderItemsMutation,
  useItemQuery,
  useAvailableInstancesQuery,
  useSignaturesQuery,
  useSignatureHoldersQuery,
  useIssueItemMutation,
  useReturnAllOfSoldierMutation,
  useReturnItemMutation,
  useReturnManyMutation,
  useIssueFormsCompanySummaryQuery,
  useIfsunQuery,
  useIfsunRecordQuery,
  useStoreItemMutation,
  useCollectStoredMutation,
  useCreditStoredMutation,
  useSummaryQuery,
  useMesakemSheetQuery,
  useSaveMesakemMutation,
  useFinishMesakemDayMutation,
  useMesakemHistoryQuery,
  useMesakemSnapshotQuery,
  useCompanyMatrixQuery,
  useMovementsQuery,
  useIntakeRecordsQuery,
  useSnapshotsQuery,
  useCreateSnapshotMutation,
  useSendSnapshotToSlackMutation,
  useDbBackupsQuery,
  useCreateDbBackupMutation,
  useSendDbBackupToSlackMutation,
  useCountSheetQuery,
  useSaveCountMutation,
  useCloseCountMutation,
  useReopenCountMutation,
  useDeleteCountMutation,
  useDeleteSnapshotMutation,
  useDeleteDbBackupMutation,
  useCreateItemMutation,
  useUpdateItemMutation,
  useLazyDeletionCheckQuery,
  useItemKitQuery,
  useBattalionQuery,
  useModulesQuery,
  useSlackQuery,
  useSetSlackChannelMutation,
  usePushStatusQuery,
  useSubscribePushMutation,
  useUnsubscribePushMutation,
  useSendTestPushMutation,
  useNotificationsQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useSetModuleMutation,
  usePlatformBattalionsQuery,
  useCreateBattalionMutation,
  useAddBattalionAdminMutation,
  useRenameBattalionMutation,
  useActAsMutation,
  useSetBattalionLogoMutation,
  useClearBattalionLogoMutation,
  useCompaniesQuery,
  useCreateCompanyMutation,
  useUpdateCompanyMutation,
  useItemKitsQuery,
  useItemKitHistoryQuery,
  useQmItemsQuery,
  useCreateQmItemMutation,
  useUpdateQmItemMutation,
  useQmIntakeMutation,
  useQmWriteOffMutation,
  useQmMovementsQuery,
  useQmSoldierStateQuery,
  useCreateQmFormMutation,
  useQmFormsQuery,
  useQmFormsCompanySummaryQuery,
  useQmGridQuery,
  useAttentionQuery,
  useAttentionSetSerialMutation,
  useAttentionAssignMutation,
  useAttentionDismissMutation,
  useAttentionResolveConflictMutation,
  useAttentionStockSerialMutation,
  useAttentionStockCountMutation,
  useAttentionStockAlignMutation,
  useArmoryImportPreviewMutation,
  useArmoryImportCommitMutation,
  useQmImportPreviewMutation,
  useQmResetPreviewQuery,
  useSoldierErasePreviewQuery,
  useEraseSoldierMutation,
  useQmResetMutation,
  useQmImportCommitMutation,
  useQmSummaryQuery,
  useOpenHoldingsQuery,
  useQmLogQuery,
  useSaveQmCountMutation,
  useQmCountsQuery,
  useQmCountQuery,
  useQmRasapsQuery,
  useAddQmRasapMutation,
  useRemoveQmRasapMutation,
  useSaveItemKitMutation,
  useDeleteItemMutation,
  useAddInstanceMutation,
  useRemoveInstanceMutation,
  useSetInstanceStatusMutation,
  useSetInstanceStockMutation,
  useReplaceRepairedMutation,
  useWeekQuery,
  useSoldierQuery,
  useReceiptHintQuery,
  useUpdateSoldierMutation,
  useCreateSoldierMutation,
  useCheckDuplicateSoldierMutation,
  useSetSoldierEnlistedMutation,
  useEnlistAllMutation,
  useEnlistAllPreviewQuery,
  useDeleteSoldierMutation,
  useRecentCountsQuery,
  useTeamMembersQuery,
  useSetAttendanceMutation,
  useCreateTeamMemberMutation,
  useSendAttendanceWeekMutation,
  useDeleteTeamMemberMutation,
  useUsersQuery,
  useCreateUserMutation,
  useUpdateUserMutation,
  useIssueSetupLinkMutation,
  useSecurityEventsQuery,
  useSetupInfoQuery,
  useCompleteSetupMutation,
  useMfaVerifyMutation,
  useMfaEnrolStartMutation,
  useMfaEnrolConfirmMutation,
  useMfaStatusQuery,
  useMfaSetupStartMutation,
  useMfaSetupConfirmMutation,
  useMfaBackupCodesMutation,
  useMfaDisableMutation,
  useMfaOverviewQuery,
  useSetMfaEnforcedMutation,
  useResetUserMfaMutation,
  useUnlockUserMutation,
  useDeleteUserMutation,
  useServicePeriodsQuery,
  useActiveServicePeriodQuery,
  useCreateServicePeriodMutation,
  useUpdateServicePeriodMutation,
  useCompanyAllocationsQuery,
  useSetCompanyAllocationMutation,
  useAddGridItemMutation,
  useRemoveGridItemMutation,
  useSetOnHandOverrideMutation,
  useSoldierAllocationsQuery,
  useCompanySoldiersQuery,
  useSetSoldierAllocationMutation,
  useIssueBundleQuery,
  useLazyIssueBundleQuery,
  useSoldierEntitlementQuery,
  useIssueFormsQuery,
  useIssueFormQuery,
  useCreateIssueFormMutation,
  useUpdateIssueFormMutation,
  useReissueIssueFormMutation,
  useReissueWithoutFormMutation,
  useSubmitIntakeMutation,
  useCheckIntakeMutation,
} = api;
