import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { ADMIN_ERROR_TEXTS, ApiError, CLIENT_ERROR_TEXTS, errorText } from './errors';

// The backend's own list of error codes (a plain CommonJS file).
const backendCodes = Object.keys(createRequire(import.meta.url)('../../../backend/src/lib/errorCodes.js') as Record<string, number>);

describe('the table of error texts', () => {
  it('reads the real list of the backend (not an empty one)', () => {
    expect(backendCodes.length).toBeGreaterThan(100);
    expect(backendCodes).toContain('INVALID_CREDENTIALS');
  });
  it('has a text for every error code of the backend (the test fails when the backend adds one)', () => {
    expect(backendCodes.filter((code) => ADMIN_ERROR_TEXTS[code] === undefined)).toEqual([]);
  });
  it('names no code that the backend does not have', () => {
    expect(Object.keys(ADMIN_ERROR_TEXTS).filter((code) => !backendCodes.includes(code))).toEqual([]);
  });
  it('has no empty text and no text that is just a code', () => {
    for (const [code, text] of Object.entries(ADMIN_ERROR_TEXTS)) {
      expect(text.length, code).toBeGreaterThan(10);
      expect(text, code).not.toMatch(/^[A-Z_]+$/);
    }
  });
  it('never says whether the username or the password was wrong (roadmap A-4.4)', () => {
    expect(ADMIN_ERROR_TEXTS.INVALID_CREDENTIALS).toBe('The username or the password is wrong.');
  });
});

describe('errorText', () => {
  it('uses the table for an API refusal', () => {
    expect(errorText(new ApiError(409, 'ALREADY_REVERSED', 'This transaction was already reversed.'))).toBe(ADMIN_ERROR_TEXTS.ALREADY_REVERSED);
  });
  it('adds the server detail for the codes whose message says what exactly was wrong', () => {
    expect(errorText(new ApiError(422, 'VALIDATION_FAILED', 'The reason is required.'))).toBe('Some fields are missing or invalid. (The reason is required.)');
  });
  it('does not repeat a server message that is the same as the text', () => {
    const same = ADMIN_ERROR_TEXTS.VALIDATION_FAILED ?? '';
    expect(errorText(new ApiError(422, 'VALIDATION_FAILED', same))).toBe(same);
  });
  it('explains a network failure', () => {
    expect(errorText(new ApiError(0, 'NETWORK_ERROR', 'x'))).toBe(CLIENT_ERROR_TEXTS.NETWORK_ERROR);
  });
  it('falls back to the server message for a code it does not know, and to a plain text for anything else', () => {
    expect(errorText(new ApiError(418, 'BRAND_NEW_CODE', 'The server says so.'))).toBe('The server says so.');
    expect(errorText(new Error('boom'))).toBe(CLIENT_ERROR_TEXTS.UNEXPECTED_RESPONSE);
  });
});
