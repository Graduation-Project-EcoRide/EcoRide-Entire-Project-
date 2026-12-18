import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, OTHER_SECURITY_HEADERS, securityHeaders, socketOrigin } from './securityHeaders';

const conf = readFileSync(path.join(process.cwd(), 'deploy', 'security-headers.conf'), 'utf8');
const headerLine = (name: string): string => {
  const line = conf.split('\n').find((l) => l.startsWith(`add_header ${name} `));
  if (!line) throw new Error(`deploy/security-headers.conf has no ${name}`);
  return /^add_header \S+ "(.*)" always;$/.exec(line)?.[1] ?? '';
};

describe('the production security headers', () => {
  it('nginx sends the Content-Security-Policy the browser tests ran with', () => {
    const fromNginx = headerLine('Content-Security-Policy').replace('API_WS_ORIGIN', socketOrigin('https://api.example.org')).replace('API_ORIGIN', 'https://api.example.org');
    expect(fromNginx).toBe(contentSecurityPolicy('https://api.example.org'));
  });

  it('nginx sends the other headers with the same values', () => {
    for (const [name, value] of Object.entries(OTHER_SECURITY_HEADERS)) expect(headerLine(name)).toBe(value);
    expect(headerLine('Strict-Transport-Security')).toMatch(/^max-age=\d{8,}/);
  });

  it('the policy has no inline script, no eval, no framing and only the API as another origin', () => {
    const csp = contentSecurityPolicy('https://api.example.org');
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toMatch(/script-src[^;]*('unsafe-inline'|'unsafe-eval'|\*)/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp.match(/https?:\/\/[^\s;]+|wss?:\/\/[^\s;]+/g)).toEqual(['https://api.example.org', 'wss://api.example.org']);
  });

  it('turns the API origin into the socket origin', () => {
    expect(socketOrigin('http://localhost:3000')).toBe('ws://localhost:3000');
    expect(socketOrigin('https://api.example.org')).toBe('wss://api.example.org');
    expect(Object.keys(securityHeaders('https://a.b'))).toContain('Content-Security-Policy');
  });
});

describe('the bundle check', () => {
  const run = (files: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bundle-'));
    mkdirSync(path.join(dir, 'assets'));
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    try {
      return spawnSync(process.execPath, [path.join(process.cwd(), 'scripts', 'check-bundle.mjs'), dir], { encoding: 'utf8' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('passes a clean build', () => {
    expect(run({ 'index.html': '<html></html>', 'assets/app.js': 'console.log("hello")' }).status).toBe(0);
  });

  it('fails when a token, a key, the seed password or a source map is in the build', () => {
    const jwt = `eyJ${'a'.repeat(20)}.eyJ${'b'.repeat(20)}.${'c'.repeat(20)}`;
    for (const bad of [`const t="${jwt}"`, '-----BEGIN PRIVATE KEY-----', 'const k="Test@1234"', '//# sourceMappingURL=app.js.map']) {
      const result = run({ 'index.html': '<html></html>', 'assets/app.js': bad });
      expect([bad, result.status]).toEqual([bad, 1]);
    }
    expect(run({ 'index.html': '', 'assets/app.js.map': '{}' }).status).toBe(1);
  });
});
