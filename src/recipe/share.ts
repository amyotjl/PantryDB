// What another app shares with Pantry, and the caption of an Instagram post.
// Instagram's share button sends only the post's link, so the caption has to
// be read from the post's public page, or pasted when Instagram asks to log in.

const INSTAGRAM_URL = /https?:\/\/(?:www\.|m\.)?instagram\.com\/[^\s"'<>]+/i;
const POST_PATH = /^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)/i;

export interface SharedPost {
  /** The post's address without tracking parameters (igsh, utm_…). */
  url: string;
  /** Whatever came with the link, for apps that share the caption too. */
  extraText: string;
}

/** The Instagram link in shared text, or null when there is none. */
export function findInstagramPost(shared: string): SharedPost | null {
  const match = INSTAGRAM_URL.exec(shared);
  if (!match) return null;
  let url: URL;
  try {
    url = new URL(match[0].replace(/[).,;!?]+$/, ''));
  } catch {
    return null;
  }
  const post = POST_PATH.exec(url.pathname);
  // A share link (instagram.com/share/…) redirects to the post; keep it whole.
  const clean = post
    ? `https://www.instagram.com/${post[1].toLowerCase() === 'reels' ? 'reel' : post[1].toLowerCase()}/${post[2]}/`
    : `https://www.instagram.com${url.pathname}`;
  const extraText = shared.replace(match[0], '').trim();
  return { url: clean, extraText };
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', ndash: '–', mdash: '—',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function metaContent(html: string, key: string): string | null {
  // property= or name= may come before or after content=.
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = /\b(?:property|name)\s*=\s*"([^"]*)"/i.exec(tag)?.[1];
    if (name?.toLowerCase() !== key) continue;
    const content = /\bcontent\s*=\s*"([^"]*)"/i.exec(tag)?.[1];
    if (content) return decodeEntities(content);
  }
  return null;
}

// "1,234 likes, 56 comments - someone on January 4, 2024: "caption""
const LIKES_PREFIX = /^[\d.,\s]*[kKmM]?\s*likes?,\s*[\d.,\s]*[kKmM]?\s*comments?\s*-\s*[^:]{1,80}?:\s*/i;
// "Someone on Instagram: "caption""
const ON_INSTAGRAM_PREFIX = /^[^:]{1,80}\bon Instagram:\s*/i;

function unwrap(text: string): string {
  const t = text.trim();
  const quoted = /^["“](.*)["”]\.?$/s.exec(t);
  return (quoted ? quoted[1] : t).trim();
}

/**
 * The caption from the HTML of a public Instagram post page, or null when the
 * page has none (usually: Instagram answered with its login page).
 */
export function captionFromHtml(html: string): string | null {
  const candidates: string[] = [];
  for (const key of ['og:description', 'description', 'twitter:description']) {
    const value = metaContent(html, key);
    if (!value) continue;
    if (LIKES_PREFIX.test(value)) candidates.push(unwrap(value.replace(LIKES_PREFIX, '')));
  }
  const title = metaContent(html, 'og:title');
  if (title && ON_INSTAGRAM_PREFIX.test(title)) candidates.push(unwrap(title.replace(ON_INSTAGRAM_PREFIX, '')));
  // The longest one: og:title is often cut short.
  const best = candidates.filter(Boolean).sort((a, b) => b.length - a.length)[0];
  return best ?? null;
}
