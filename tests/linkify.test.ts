import { linkify } from "../src/web/linkify.ts";
import { assertEquals, test } from "./harness.ts";

const link = (url: string) => ({ text: url, url });

test("linkify: a bare address becomes a link, punctuation stays outside", () => {
  assertEquals(linkify("see https://example.com/a?b=1."), ["see ", link("https://example.com/a?b=1"), "."]);
  assertEquals(linkify("(http://x.test/p)"), ["(", link("http://x.test/p"), ")"]);
  assertEquals(linkify("https://en.wikipedia.org/wiki/Foo_(bar)!"), [link("https://en.wikipedia.org/wiki/Foo_(bar)"), "!"]);
  assertEquals(linkify("a https://a.test b https://b.test"), ["a ", link("https://a.test"), " b ", link("https://b.test")]);
});

test("linkify: only http and https, and words without addresses stay whole", () => {
  assertEquals(linkify("javascript:alert(1) ftp://x.test mailto:a@b.test"), ["javascript:alert(1) ftp://x.test mailto:a@b.test"]);
  assertEquals(linkify("no links here"), ["no links here"]);
  assertEquals(linkify(""), []);
});
