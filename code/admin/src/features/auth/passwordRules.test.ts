import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { changePasswordSchema, newPasswordSchema } from './passwordRules';

// The backend's own rule: the website must tell the admin exactly what the server will accept.
const backend = createRequire(import.meta.url)('../../../../backend/src/lib/validate.js') as { password: { safeParse: (v: unknown) => { success: boolean } } };

const SAMPLES = ['', 'short1', 'abcdefg1', 'ABCDEFG1', 'abcdefgh', '12345678', 'Passw0rd', 'a1'.repeat(32), 'a1'.repeat(33), 'Test@1234', 'päss wörd1', ' abcdefg1'];

describe('the new-password rule', () => {
  it.each(SAMPLES)('accepts and refuses %j exactly as the backend does', (sample) => {
    expect(newPasswordSchema.safeParse(sample).success).toBe(backend.password.safeParse(sample).success);
  });
});

describe('the change-password form', () => {
  const ok = { currentPassword: 'Test@1234', newPassword: 'NewPass123', confirmPassword: 'NewPass123' };
  it('accepts a good change', () => {
    expect(changePasswordSchema.safeParse(ok).success).toBe(true);
  });
  it('wants the new password twice', () => {
    expect(changePasswordSchema.safeParse({ ...ok, confirmPassword: 'NewPass124' }).error?.issues[0]?.message).toBe('The two new passwords are not the same.');
  });
  it('refuses a new password that is the current one', () => {
    expect(changePasswordSchema.safeParse({ ...ok, newPassword: 'Test@1234', confirmPassword: 'Test@1234' }).error?.issues[0]?.message).toBe('The new password must be different from the current one.');
  });
  it('needs the current password', () => {
    expect(changePasswordSchema.safeParse({ ...ok, currentPassword: '' }).success).toBe(false);
  });
});
