/**
 * Turns a video page URL (YouTube watch/share link, …)
 * into the matching iframe-embeddable URL, so exercise videos can play inline
 * instead of sending the coach to another tab. Falls back to the original URL
 * for anything already embeddable (e.g. a direct .mp4) or unrecognized.
 */
/**
 * The URL if it is one a browser may be pointed at, otherwise null.
 *
 * `exercises.video_url` is stored by the panel and then rendered on the
 * trainee's dashboard — as the `href` of a link and as the `src` of an embed.
 * Nothing checked it at either end, so `javascript:...` in that column was a
 * script that ran in a trainee's session on click: an admin-writable field
 * reaching other people's sessions.
 *
 * Only http and https. A protocol-relative `//host/path` is refused too — it
 * inherits the page's scheme and is not something a video link needs.
 */
export function safeVideoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;

  try {
    /* A base is supplied so this works during server rendering, where there is
       no document to resolve against. It only affects relative input, which the
       protocol test below then rejects anyway. */
    const parsed = new URL(trimmed, "https://placeholder.invalid");
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.hostname === "placeholder.invalid") return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function getEmbedUrl(url: string): string | null {
  const safe = safeVideoUrl(url);
  if (!safe) return null;

  const youtube =
    safe.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]+)/);
  if (youtube) return `https://www.youtube.com/embed/${youtube[1]}`;

  /* Vimeo and Instagram were recognised on the trainee's dashboard and nowhere
     else — that page carried its own copy of this translation, which is how
     the two drifted apart. Neither host frames its own page URL: Vimeo answers
     a watch link with an X-Frame-Options that forbids it, and Instagram serves
     a login wall. So a link either becomes a player address here or it does not
     play at all, which is what the panel's two libraries were doing with one.

     Matched on the parsed hostname rather than on a substring of the whole
     address, so a path that merely contains the name is not mistaken for the
     host. */
  const host = hostnameOf(safe);

  if (host === "vimeo.com" || host === "www.vimeo.com") {
    const vimeo = safe.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;
  }

  if (host === "instagram.com" || host === "www.instagram.com") {
    const post = safe.match(/instagram\.com\/(p|reel)\/([\w-]+)/);
    if (post) return `https://www.instagram.com/${post[1]}/${post[2]}/embed`;
  }

  return safe;
}

/** The hostname of an address already known to be http(s), or null. */
function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Whether the address is a media file the browser can play by itself.
 *
 * A `<video>` element handles these natively, so there is nothing for an
 * iframe to add — the trainee's dashboard already made this distinction and
 * the panel's two libraries did not, which meant the same `.mp4` was a real
 * player on one screen and a framed document on another.
 *
 * The query string is dropped before the extension is read: a signed storage
 * URL carries its parameters after the filename.
 */
export function isDirectMediaUrl(url: string): boolean {
  const safe = safeVideoUrl(url);
  if (!safe) return false;
  return /\.(mp4|webm|ogg|ogv|mov|m4v)$/i.test(safe.split("?")[0].split("#")[0]);
}
