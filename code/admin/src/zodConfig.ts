import { z } from 'zod';

// The page runs under a Content-Security-Policy without eval (deploy/securityHeaders.ts). Zod would otherwise try to compile its checks
// with `new Function` and be refused by the browser (it falls back, but the refusal is reported as a violation): tell it not to try.
// This file is imported first by main.tsx, so it runs before any schema is made.
z.config({ jitless: true });
