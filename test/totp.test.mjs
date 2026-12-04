// RFC 6238 SHA-1 test vectors, last 6 digits. Run: npm test
import assert from 'node:assert';
import { parseOtpauth, totp } from '../dist/totp.js';

const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // ASCII "12345678901234567890"
assert.equal(await totp(secret, 59 * 1000), '287082');
assert.equal(await totp(secret, 1111111109 * 1000), '081804');
assert.equal(await totp(secret, 20000000000 * 1000), '353130');

assert.deepEqual(
  parseOtpauth('otpauth://totp/GitHub:alice%40mail.com?secret=jbswy3dpehpk3pxp&issuer=GitHub'),
  { name: 'GitHub:alice@mail.com', secret: 'JBSWY3DPEHPK3PXP' });
assert.deepEqual(
  parseOtpauth('otpauth://totp/alice?secret=JBSWY3DPEHPK3PXP&issuer=Acme'),
  { name: 'Acme:alice', secret: 'JBSWY3DPEHPK3PXP' });
assert.throws(() => parseOtpauth('https://example.com'));
assert.throws(() => parseOtpauth('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP'));
assert.throws(() => parseOtpauth('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=8'));
assert.throws(() => parseOtpauth('otpauth://totp/x?secret=not-base32!'));
assert.throws(() => parseOtpauth('otpauth://totp/x'));
console.log('ok');
