// Shows times in the reader's own time zone. The server writes them as
// "YYYY-MM-DD HH:MM UTC" (still right without JavaScript); this rewrites each
// one in place and keeps the UTC time as a tooltip.
const UTC = /(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d) UTC/g;
const HAS_UTC = /\d{4}-\d\d-\d\d \d\d:\d\d UTC/;
const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function localize(text, fmt = format) {
  return text.replace(UTC, (_m, y, mo, d, h, mi) => fmt.format(new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi))));
}

function run(root) {
  // People's own words, and anything in a form, stay exactly as written.
  const skip = (n) => n.parentElement?.closest(".words, textarea, input, script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: skip });
  const hits = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (HAS_UTC.test(n.data)) hits.push(n);
  for (const node of hits) {
    const before = node.data;
    node.data = localize(before);
    node.parentElement?.setAttribute("title", before.match(UTC)?.join(", ") ?? "");
  }
}

if (typeof document !== "undefined") run(document.body);
