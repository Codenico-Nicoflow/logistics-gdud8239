# Flaky MFA replay test

`mfa.e2e.spec.ts › accepts a code only once` computed the TOTP code from `Date.now()` twice, once per attempt. When the
30 s step rolled over between them, the second attempt was a different code, not a replay, and the server (correctly)
answered 200 instead of the expected 401. It failed on CI now and then with no related change. The test now computes
the code once and sends it twice. No production code changed.
