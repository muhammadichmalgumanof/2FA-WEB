/** Decodes an RFC 4648 base32 string. Spaces and padding are ignored. */
export function base32Decode(input: string): Uint8Array<ArrayBuffer> {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[\s=]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32 character: ' + ch);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/**
 * Reads name and secret from an {@code otpauth://totp/...} URI, the content of a 2FA QR code.
 * Only the Google Authenticator defaults are accepted (SHA1, 6 digits, 30 s), because totp() uses them.
 * Throws on any other URI.
 */
export function parseOtpauth(uri: string): { name: string; secret: string } {
  const url = new URL(uri);
  if (url.protocol !== 'otpauth:' || url.hostname !== 'totp') {
    throw new Error('Bukan QR code 2FA (otpauth://totp).');
  }
  const p = url.searchParams;
  const secret = (p.get('secret') ?? '').replace(/\s/g, '').toUpperCase();
  base32Decode(secret);
  if (!secret) throw new Error('QR code tidak berisi secret.');
  // ponytail: only default algorithm/digits/period; store them per account if a site needs other values.
  if ((p.get('algorithm') ?? 'SHA1').toUpperCase() !== 'SHA1'
    || (p.get('digits') ?? '6') !== '6' || (p.get('period') ?? '30') !== '30') {
    throw new Error('Pengaturan QR ini belum didukung (hanya SHA1, 6 digit, 30 detik).');
  }
  const label = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  const issuer = p.get('issuer');
  const name = issuer && !label.startsWith(issuer + ':') ? `${issuer}:${label}` : label;
  return { name: name || issuer || 'Tanpa nama', secret };
}

/**
 * Computes a TOTP code (RFC 6238, HMAC-SHA1, 30 s step).
 * These are the defaults Google Authenticator uses.
 */
export async function totp(secret: string, timeMs = Date.now(), digits = 6, period = 30): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const counter = Math.floor(timeMs / 1000 / period);
  const msg = new DataView(new ArrayBuffer(8));
  msg.setUint32(0, Math.floor(counter / 2 ** 32));
  msg.setUint32(4, counter >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg.buffer));
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16)
    | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
