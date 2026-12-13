// Microsoft sends a work or school sign-in back here. A sign-in client for work accounts finishes it (keeping the
// result on this device for LiveIt's calendar), then the person returns to LiveIt. KeepIt's OneDrive sign-in is
// for personal accounts and is not touched.
const back = () => location.replace('/partners/connected/?connected-app=liveit');
try {
  const {b: Auth, c: clientId} = await import('/assets/chunk-ZJ27NWFH.js');
  // Borrow the MSAL client class from KeepIt's sign-in object without letting it read this page's reply.
  const reply = location.hash || location.search;history.replaceState(null, '', location.pathname);
  const probe = new Auth({clientId, scope: 'visible_root'});await probe.initialize();
  history.replaceState(null, '', location.pathname + (reply.startsWith('#') ? reply : reply ? reply : ''));
  const PCA = probe.pca.constructor;
  const pca = new PCA({auth: {clientId, authority: 'https://login.microsoftonline.com/organizations', redirectUri: location.origin + '/auth/work/', navigateToLoginRequestUrl: false}, cache: {cacheLocation: 'localStorage'}, system: {loggerOptions: {piiLoggingEnabled: false, loggerCallback() {}}}});
  await pca.initialize();await pca.handleRedirectPromise();
  try { sessionStorage.setItem('liveit-calendar-return', 'work'); } catch {}
  back();
} catch (error) {
  const p = document.createElement('p');p.textContent = 'Work sign-in could not finish: ' + (error.errorMessage || error.message) + ' Open LiveIt → Calendars → Work for the one-time setup steps.';
  const a = document.createElement('a');a.href = '/partners/connected/?connected-app=liveit';a.textContent = 'Return to LiveIt';document.body.replaceChildren(p, a);
}
