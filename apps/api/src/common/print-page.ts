import { randomBytes } from 'node:crypto';
import type { Response } from 'express';

/**
 * The print button on the HTML print pages (1008, אפסנאות forms, ספירת נשקיה, אפסון).
 *
 * Helmet's CSP sets `script-src-attr 'none'`, which silently drops an inline
 * `onclick="window.print()"` — the button rendered but did nothing. Instead
 * each response gets a fresh nonce, allowed by its own CSP header, and one
 * nonce'd script attaches the handler. Nothing else may run on the page.
 */
export function printButton(nonce: string): string {
  // The page opens in a new tab, and a phone (an installed web app above all) has no browser back button
  // there, so the page carries its own: back when there is history, else close the tab, else the app.
  //
  // "PDF" is for the pages that have a PDF twin (every print page: `.../print` has `.../pdf`). It fetches the file as
  // soon as the page opens, so the tap itself can hand it straight to the share sheet (iOS only allows that inside
  // a tap): there the installed web app cannot print a page, but can print, save or share a file.
  return `<div class="print-bar"><button type="button" id="back-btn" style="background:#fff;color:#2f6b53;border:2px solid #2f6b53;margin-inline-end:8px">→ חזרה</button><button type="button" id="print-btn">הדפס</button><button type="button" id="pdf-btn" hidden style="margin-inline-start:8px">הורד / שתף PDF</button>
  <p id="ios-hint" hidden style="margin:8px 0 0;font-size:13px;color:#444">באייפון, אם ההדפסה לא נפתחת: לחץ על ״הורד / שתף PDF״ ← ״הדפסה״ או ״שמור ב‑קבצים״.</p></div>
  <script nonce="${nonce}">
    var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) document.getElementById('ios-hint').hidden = false;
    document.getElementById('print-btn').addEventListener('click', function () { window.print(); });
    document.getElementById('back-btn').addEventListener('click', function () {
      if (window.history.length > 1) { window.history.back(); return; }
      window.close();
      setTimeout(function () { window.location.href = '/'; }, 150);
    });

    var pdfBtn = document.getElementById('pdf-btn');
    // Every print page has a PDF twin at the same address with print → pdf.
    var pdfNames = { '/api/issue-forms/': 'form-1008.pdf', '/api/quartermaster/forms/': 'form-qm.pdf', '/api/counts/': 'count.pdf', '/api/ifsun/': 'ifsun.pdf' };
    var pdfName = null;
    for (var prefix in pdfNames) { if (window.location.pathname.indexOf(prefix) === 0) pdfName = pdfNames[prefix]; }
    if (pdfName) {
      pdfBtn.hidden = false;
      var pdfUrl = window.location.pathname.replace(/print$/, 'pdf') + window.location.search;
      var fileName = pdfName;
      var ready = fetch(pdfUrl, { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('pdf'); return r.blob(); })
        .then(function (b) { return new File([b], fileName, { type: 'application/pdf' }); });
      ready.catch(function () {});
      var download = function (file) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      };
      pdfBtn.addEventListener('click', function () {
        var label = pdfBtn.textContent;
        pdfBtn.disabled = true;
        pdfBtn.textContent = 'מכין…';
        ready.then(function (file) {
          var touch = navigator.maxTouchPoints > 0;
          if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
            return navigator.share({ files: [file] }).catch(function (e) {
              if (e && e.name === 'AbortError') return;
              download(file);
            });
          }
          download(file);
        }).catch(function () { window.location.href = pdfUrl; })
          .then(function () { pdfBtn.disabled = false; pdfBtn.textContent = label; });
      });
    }
  </script>`;
}

export function sendPrintPage(res: Response, render: (nonce: string) => string): void {
  const nonce = randomBytes(16).toString('base64');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Holds names, מ.א. and signatures — never cached by a proxy.
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
  );
  res.send(render(nonce));
}

/** A generated PDF. Holds names and signatures, so never cached by a proxy. */
export function sendPdf(res: Response, pdf: Buffer, filename: string): void {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store, private');
  res.send(pdf);
}
