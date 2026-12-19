// One plug per platform: build() makes the exact request we would send, send() sends it, refresh() renews the login.
// Official APIs only. A new platform = one new file here plus its line in rules.mjs.
import { facebook, instagram } from './meta.mjs';
import { tiktok } from './tiktok.mjs';
import { x } from './x.mjs';
import { youtube } from './youtube.mjs';

export const adapters = { youtube, tiktok, instagram, facebook, x };
