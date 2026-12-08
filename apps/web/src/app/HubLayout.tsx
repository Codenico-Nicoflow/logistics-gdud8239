import { Outlet, useLocation } from 'react-router-dom';
import { ChipBar, TabBar } from '../components/ui';
import { tabAddress, visibleBooks, visibleTabs, type HubDef, type Viewer } from './navConfig';

/**
 * Frames one rail entry's screens. The bar only appears when the role can open more than one of them:
 * a viewer in נשקיה, or a סמג"ד in דוחות, sees the single screen alone, not a lone tab.
 *
 * A hub with `books` (דוחות) shows one tab per book and, under the open book, its screens as floating chips. A
 * book with one screen, or a person who can open one book only, gets no bar they cannot use.
 */
export function HubLayout({ hub, viewer }: { hub: HubDef; viewer: Viewer }) {
  const { pathname } = useLocation();
  const tabs = visibleTabs(hub, viewer);

  if (hub.books) {
    const books = visibleBooks(hub, viewer);
    const here = pathname.replace(/\/+$/, '') || '/';
    const open = books.find((b) => b.tabs.some((t) => tabAddress(hub, t) === here)) ?? books[0];
    return (
      <>
        {books.length > 1 && (
          <TabBar
            tabs={books.map((b) => ({
              to: tabAddress(hub, b.tabs[0]!),
              label: b.book.label,
              end: false,
              active: b === open,
            }))}
          />
        )}
        {open && open.tabs.length > 1 && (
          <ChipBar chips={open.tabs.map((t) => ({ to: tabAddress(hub, t), label: t.chip ?? t.label }))} />
        )}
        {/* Keyed on the address so each report eases in as the chip's pill arrives. */}
        <div key={here} className="view-in">
          <Outlet />
        </div>
      </>
    );
  }

  return (
    <>
      {tabs.length > 1 && (
        <TabBar tabs={tabs.map((t) => ({ to: tabAddress(hub, t), label: t.label, end: t.path === '' }))} />
      )}
      <Outlet />
    </>
  );
}
