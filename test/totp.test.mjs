// RFC 6238 SHA-1 test vectors, last 6 digits. Run: npm test
import assert from 'node:assert';
import { totp } from '../dist/totp.js';

const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // ASCII "12345678901234567890"
assert.equal(await totp(secret, 59 * 1000), '287082');
assert.equal(await totp(secret, 1111111109 * 1000), '081804');
assert.equal(await totp(secret, 20000000000 * 1000), '353130');
console.log('ok');
