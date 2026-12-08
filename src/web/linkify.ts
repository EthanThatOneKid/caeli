// Finds bare web addresses in people's words so pages can link them. Only
// http and https; the words themselves never change.

/** A run of words, or a link with the exact text it was typed as. */
export type Piece = string | { text: string; url: string };

const URL_LIKE = /\bhttps?:\/\/[^\s<>"]+/gi;
/** Punctuation that ends a sentence rather than the address. */
const TRAILING = /[.,;:!?'"\]]+$/;

export function linkify(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_LIKE)) {
    let url = match[0].replace(TRAILING, "");
    // Keep a closing parenthesis only when the address opened one.
    while (url.endsWith(")") && count(url, "(") < count(url, ")")) url = url.slice(0, -1);
    const start = match.index ?? 0;
    if (!isWebUrl(url)) continue;
    if (start > last) out.push(text.slice(last, start));
    out.push({ text: url, url });
    last = start + url.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function count(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

function isWebUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.length > 0;
  } catch {
    return false;
  }
}
