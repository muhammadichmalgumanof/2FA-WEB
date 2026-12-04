import { fromB64, toB64 } from './vault.js';

/*
 * Touch ID through a passkey with the WebAuthn PRF extension.
 * The PRF extension returns the same 32 secret bytes for the same passkey and salt.
 * Those bytes wrap the vault key, so Touch ID really decrypts and is not only a gate.
 * The RP ID defaults to the extension ID, so the passkey belongs to this extension only.
 * PRF works with passkeys saved in Apple Passwords (iCloud Keychain).
 * It does not work with passkeys saved in the browser profile.
 */

/** The PRF extension types are not in every TypeScript DOM lib, so they are typed here. */
interface PrfResults {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
}

const resultsOf = (cred: Credential | null): PrfResults =>
  (cred as PublicKeyCredential).getClientExtensionResults() as PrfResults;

/** Asks Touch ID for the PRF output of one passkey. */
export async function getPrf(credId: string, prfSalt: string): Promise<ArrayBuffer> {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: fromB64(credId) }],
      extensions: { prf: { eval: { first: fromB64(prfSalt) } } } as AuthenticationExtensionsClientInputs,
    },
  });
  const first = resultsOf(cred).prf?.results?.first;
  if (!first) throw new Error('Passkey ini tidak mendukung Touch ID untuk extension (PRF).');
  return first;
}

/**
 * Creates the Touch ID passkey and returns its PRF output.
 * The output is read twice and compared, because the vault would be lost if it were not stable.
 */
export async function registerTouchId(): Promise<{ credId: string; prfSalt: string; prf: ArrayBuffer }> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: '2FA-WEB' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: '2FA-WEB', displayName: '2FA-WEB extension' },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  }) as PublicKeyCredential;
  if (resultsOf(cred).prf?.enabled !== true) {
    throw new Error('Passkey tersimpan di tempat yang tidak mendukung. Ulangi, lalu pilih "Save another way" dan "Apple Passwords".');
  }
  const credId = toB64(new Uint8Array(cred.rawId));
  const prfSalt = toB64(salt);
  const first = resultsOf(cred).prf?.results?.first ?? await getPrf(credId, prfSalt);
  const again = await getPrf(credId, prfSalt);
  if (toB64(new Uint8Array(first)) !== toB64(new Uint8Array(again))) {
    throw new Error('Touch ID memberi kunci yang berbeda-beda, jadi tidak aman dipakai.');
  }
  return { credId, prfSalt, prf: first };
}
