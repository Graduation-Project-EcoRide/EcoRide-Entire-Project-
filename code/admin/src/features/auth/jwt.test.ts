import { describe, expect, it } from 'vitest';
import { makeToken } from '../../test/token';
import { tokenExpiry } from './jwt';

describe('tokenExpiry', () => {
  it('reads the exp claim of a token', () => {
    const before = Date.now();
    const expiry = tokenExpiry(makeToken({ expiresInSec: 3600 }));
    expect(expiry).not.toBeNull();
    expect(expiry!.getTime()).toBeGreaterThan(before + 3_590_000);
    expect(expiry!.getTime()).toBeLessThan(before + 3_610_000);
  });
  it('reads a token whose payload needs base64url padding', () => {
    for (let role = 'a'; role.length < 9; role += 'b') expect(tokenExpiry(makeToken({ role }))).toBeInstanceOf(Date);
  });
  it('returns null for anything that is not a token with a numeric exp', () => {
    expect(tokenExpiry('')).toBeNull();
    expect(tokenExpiry('abc')).toBeNull();
    expect(tokenExpiry('a.b.c')).toBeNull();
    expect(tokenExpiry(`a.${btoa('{"exp":"soon"}')}.c`)).toBeNull();
    expect(tokenExpiry(`a.${btoa('{"sub":1}')}.c`)).toBeNull();
    expect(tokenExpiry(`a.${btoa('[]')}.c`)).toBeNull();
  });
});
