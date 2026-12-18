/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The backend's origin, without /api/v1 (see .env.example). Not a secret. */
  readonly VITE_API_BASE_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
