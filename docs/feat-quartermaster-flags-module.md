# אפסנאות, step 1: access flags and the `quartermaster` module

First of seven branches that add אפסנאות (personal and unit equipment, separate from the נשקיה). This one adds **no
screen and no equipment table**: it only decides who may be let in, and lets a battalion switch the whole thing on.

## What it does

- **Two flags on a user**, `armoryAccess` (default `true`) and `quartermasterAccess` (default `false`). They only
  matter for the `logistics` role. Admin always works in both; `viewer` and the reserve-duty roles never reach אפסנאות.
  Existing users get the defaults, so nobody gains or loses access when the migration lands.
- **`canUseDomain(user, domain)`** (`auth/domain-access.ts`, mirrored in `web/src/lib/domainAccess.ts`) is the one rule.
  `@RequireDomain('armory' | 'quartermaster')` plus the global `DomainGuard` enforce it on the server.
  The armory only ever *narrows a logistics user*: viewers and the other roles keep reading it through their own `@Roles`.
- **The armory controllers** (`items`, `signatures`, `intake`, `counts`, `issue-forms`) carry `@RequireDomain('armory')`,
  so a logistics user without the armory is refused there. Soldiers, reports and movements stay shared.
- **Flags are read from the database on every request** (they ride on `AuthUser`, not the token), so changing them
  applies on the next click without signing the person out.
- **A logistics account with neither world is refused** (create and update): it would sign in to nothing.
- **Module `quartermaster`**, **off by default**. Every other module is on when a battalion has no stored row;
  this one is the deliberate exception (`MODULE_DEFAULT_ON` in `module-manifest.ts`), because it changes how the
  armory behaves (a later step blocks a final return while אפסנאות equipment is open) and must not start by surprise
  in a battalion that is not ready. The platform operator turns it on per battalion on מערכת ← מודולים.
- **Users screen**: a logistics user gets an "גישה" box with נשקיה / אפסנאות checkboxes (the shared animated
  `Checkbox`, full-width tap rows, works in the phone modal). אפסנאות is offered only while the module is on. The list
  shows the ticked worlds as tags.
- **Navigation**: tabs carry `domain`; a quartermaster-only logistics user does not see the armory tabs (ניפוק, חתימות,
  ספירה). The אפסנאות hub itself arrives with the next steps.

## Also fixed

`useModules().isLoading` is now true for the first answer only. A failed `/api/modules` read is fetched again whenever
another screen subscribes, which flipped the app's route gate back to a spinner and unmounted the very screen that
subscribed, in a loop. It only showed once a screen other than the shell read the modules and the read failed.

## Not here

Tables, catalog, ניפוק, the grid, ספירה, the Excel import and the two hooks into the armory (receipt hint, final-return
block) are the following steps. See the plan in the PR description.
