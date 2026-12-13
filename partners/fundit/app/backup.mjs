// Passphrase-protected FundIt backups: AES-GCM with a key derived by PBKDF2 (SHA-256, 310,000 rounds).
// The passphrase is never stored; without it the backup cannot be opened.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = bytes => btoa(String.fromCharCode(...bytes));
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
async function key(passphrase, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
export async function encryptBackup(text, passphrase) {
  if (!passphrase || passphrase.length < 8) throw Error('Use a passphrase of at least 8 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), rounds = 310000;
  const data = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await key(passphrase, salt, rounds), enc.encode(text)));
  return JSON.stringify({format: 'fundit-backup-v1', kdf: 'PBKDF2-SHA256', rounds, salt: b64(salt), iv: b64(iv), data: b64(data)});
}
export async function decryptBackup(blob, passphrase) {
  let box; try { box = JSON.parse(blob); } catch { throw Error('This is not a FundIt backup file.'); }
  if (box.format !== 'fundit-backup-v1') throw Error('This is not a FundIt backup file.');
  try {
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(box.iv)}, await key(passphrase, unb64(box.salt), box.rounds), unb64(box.data));
    return dec.decode(plain);
  } catch { throw Error('Wrong passphrase, or the backup file is damaged.'); }
}
