import { existsSync } from 'node:fs';

// Load apps/server/.env (secrets live there and are git-ignored).
const path = new URL('../.env', import.meta.url).pathname;
if (existsSync(path)) process.loadEnvFile(path);

export const env = {
  icloudEmail: process.env.ICLOUD_EMAIL ?? '',
  icloudPassword: process.env.ICLOUD_APP_PASSWORD ?? '',
  outlookPersonalIcs: process.env.OUTLOOK_PERSONAL_ICS ?? '',
  outlookUniIcs: process.env.OUTLOOK_UNI_ICS ?? '',
};
