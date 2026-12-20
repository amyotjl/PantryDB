// Reads the caption of a public Instagram post from its web page. One plain
// request, made only when a post is shared with the app. Instagram often
// answers with its login page instead; the caller then asks for the caption to
// be pasted.
import { captionFromHtml, findInstagramPost } from './share';

const TIMEOUT_MS = 12000;

export type CaptionResult =
  /** url: the post's own address, when a share link redirected to it. */
  | { ok: true; caption: string; url: string }
  /** blocked: the page came back without a caption (login page); offline: no answer at all. */
  | { ok: false; reason: 'blocked' | 'offline'; url: string };

export async function fetchInstagramCaption(url: string): Promise<CaptionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'text/html' },
      credentials: 'omit',
    });
    const landed = response.url ? findInstagramPost(response.url)?.url : undefined;
    const postUrl = landed && /\/(?:p|reel|tv)\/[\w-]+\/$/.test(landed) ? landed : url;
    if (!response.ok) return { ok: false, reason: 'blocked', url: postUrl };
    const caption = captionFromHtml(await response.text());
    return caption ? { ok: true, caption, url: postUrl } : { ok: false, reason: 'blocked', url: postUrl };
  } catch {
    return { ok: false, reason: 'offline', url };
  } finally {
    clearTimeout(timer);
  }
}
