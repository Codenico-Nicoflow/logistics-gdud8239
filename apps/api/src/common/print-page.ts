import { randomBytes } from 'node:crypto';
import type { Response } from 'express';

/**
 * The print button on the HTML print pages (1008, ספירת נשקיה).
 *
 * Helmet's CSP sets `script-src-attr 'none'`, which silently drops an inline
 * `onclick="window.print()"` — the button rendered but did nothing. Instead
 * each response gets a fresh nonce, allowed by its own CSP header, and one
 * nonce'd script attaches the handler. Nothing else may run on the page.
 */
export function printButton(nonce: string): string {
  // The page opens in a new tab, and a phone (an installed web app above all) has no browser back button
  // there, so the page carries its own: back when there is history, else close the tab, else the app.
  return `<div class="print-bar"><button type="button" id="back-btn" style="background:#fff;color:#2f6b53;border:2px solid #2f6b53;margin-inline-end:8px">→ חזרה</button><button type="button" id="print-btn">הדפס / שמור כ‑PDF</button>
  <p id="ios-hint" hidden style="margin:8px 0 0;font-size:13px;color:#444">באייפון, אם ההדפסה לא נפתחת: לחץ על כפתור השיתוף של Safari ← ״הדפסה״ (או ״שמור ב‑קבצים״ ל‑PDF). באפליקציה המותקנת — פתח את הכתובת ב‑Safari.</p></div>
  <script nonce="${nonce}">
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      document.getElementById('ios-hint').hidden = false;
    }
    document.getElementById('print-btn').addEventListener('click', function () { window.print(); });
    document.getElementById('back-btn').addEventListener('click', function () {
      if (window.history.length > 1) { window.history.back(); return; }
      window.close();
      setTimeout(function () { window.location.href = '/'; }, 150);
    });
  </script>`;
}

export function sendPrintPage(res: Response, render: (nonce: string) => string): void {
  const nonce = randomBytes(16).toString('base64');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Holds names, מ.א. and signatures — never cached by a proxy.
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
  );
  res.send(render(nonce));
}
