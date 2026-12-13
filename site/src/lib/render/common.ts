// Small pieces every page uses: the language badge, a name with its tags,
// the (i) tips, a test's icon. Pure functions returning HTML strings.

import { LOGO_DARK_TILE, backendColor, luminance } from '../colors';
import { languageLabel, monogramOf } from '../copy';
import { href } from '../href';
import { esc } from '../html';
import { icon, type IconName } from '../icons';
import type { BackendResult } from '../types';

/** A framework's language mark: the language's logo on its fixed tile, or
 * its two-letter tag on the framework's colour. Decorative: the language is
 * always said in words beside it. */
export function langBadge(key: string, language: string, size = 26): string {
  const dark = LOGO_DARK_TILE[language];
  const radius = Math.round(size * 0.24);
  if (dark !== undefined) {
    return `<span class="logo ${dark ? 'dark' : 'light'}" style="width:${size}px;height:${size}px;border-radius:${radius}px" aria-hidden="true"><img src="${href(`logos/${language}.svg`)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async"></span>`;
  }
  const c = backendColor(key);
  const ink = luminance(c) > 0.28 ? '#141614' : '#ffffff';
  return `<span class="logo mono" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.46)}px;--c:${c};--ink:${ink}" aria-hidden="true">${esc(monogramOf(language))}</span>`;
}

/** The name with what sets it apart beside it, as small labels: its
 * database (with a database icon) and its variant. */
export function nameTags(b: BackendResult): string {
  const db = b.db === 'none' ? 'Embedded' : b.db === 'postgres' ? 'Postgres' : null;
  const tags = b.tags
    .map((t) => `<span class="tag">${t === db ? icon('storage', 13) : ''}${esc(t)}</span>`)
    .join(' ');
  return `<span class="name">${esc(b.baseName)}</span>${tags ? ` ${tags}` : ''}`;
}

/** An (i) that opens [text] as a popover; works without JavaScript. [id]
 * must be unique on the page. */
export function tip(id: string, text: string, label: string): string {
  const tid = `tip-${id.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  return `<button type="button" class="tip-button" popovertarget="${tid}" aria-label="${esc(`What ${label} means`)}">${icon('info', 17)}</button><span popover id="${tid}" class="tip" role="tooltip">${esc(text)}</span>`;
}

/** The icon for a test: a feed for Everyday use, both ways for the
 * typical app, down for reading, up for saving, a bolt for no database. */
export function testIcon(id: string): IconName {
  switch (id) {
    case 'app_mix':
      return 'feed';
    case 'db_mixed':
    case 'db_test':
      return 'swapVert';
    case 'db_read':
      return 'download';
    case 'db_write':
      return 'upload';
    case 'no_db':
    case 'no_db_test':
      return 'bolt';
    default:
      return 'science';
  }
}

/** "Rust" with its logo, as a group heading in lists. */
export function languageHeading(key: string, language: string): string {
  return `<span class="lang-head">${langBadge(key, language, 20)}<span>${esc(languageLabel(language))}</span></span>`;
}
