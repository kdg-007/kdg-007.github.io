// Google sends the person back here with a short-lived calendar key in the address (#access_token=…).
// Keep it on this device for LiveIt, remove it from the address, and return to LiveIt.
const p = new URLSearchParams(location.hash.slice(1)), expected = (() => { try { return JSON.parse(localStorage.getItem('liveit.google.state.v1')); } catch { return null; } })();
history.replaceState(null, '', location.pathname);
try {
  localStorage.removeItem('liveit.google.state.v1');
  if (p.get('error')) localStorage.setItem('liveit.google.result.v1', JSON.stringify({error: p.get('error')}));
  else if (!expected || p.get('state') !== expected) localStorage.setItem('liveit.google.result.v1', JSON.stringify({error: 'the reply did not match this device’s request'}));
  else if (p.get('access_token')) localStorage.setItem('liveit.google.token.v1', JSON.stringify({access_token: p.get('access_token'), expires_at: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000, scope: p.get('scope') || ''}));
  sessionStorage.setItem('liveit-calendar-return', 'google');
} catch {}
location.replace('/partners/connected/?connected-app=liveit');
