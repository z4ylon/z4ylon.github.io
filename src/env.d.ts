/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly BANDSINTOWN_APP_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
