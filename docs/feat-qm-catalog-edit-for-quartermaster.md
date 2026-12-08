# אפסנאות catalog: add and edit items for the quartermaster

Creating and editing items in the אפסנאות catalog was admin only (`@Roles('admin')` on `POST /quartermaster/items` and
`PATCH /quartermaster/items/:id`, `isAdmin` on the page), so a חייל אפסנאות saw no "פריט חדש" and no edit button.

- The two routes now follow the controller's rule: `admin` and `logistics` with the אפסנאות box ticked (`@RequireDomain`).
  An armory-only logistics user and a viewer are still refused.
- The page takes `canManage` (admin or logistics) instead of `isAdmin`: "פריט חדש", edit, and "show inactive".
- Nothing else changes: the armory catalog stays admin only, the admin reset stays admin only, and מצבה still moves only
  by קליטה / גריעה (an opening quantity on a new item is recorded as a קליטה).

Tests: `quartermaster-catalog.e2e.spec.ts` (quartermaster user can create/edit; armory-only and viewer get 403).
