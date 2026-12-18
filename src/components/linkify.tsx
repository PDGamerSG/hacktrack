import { Fragment } from "react";

// http(s) links and bare "www." links. Nothing else becomes a link, so no javascript: or data: URLs.
const URL_RE = /(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+)/gi;
// Punctuation that usually ends a sentence rather than the link.
const TRAILING = /[.,;:!?'"]+$/;

/** Splits off trailing punctuation, and a closing bracket that has no opening one in the link. */
function trimUrl(raw: string): [string, string] {
  let url = raw;
  let rest = "";
  for (;;) {
    const punct = url.match(TRAILING);
    if (punct) {
      rest = punct[0] + rest;
      url = url.slice(0, -punct[0].length);
      continue;
    }
    const last = url.at(-1);
    const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
    if (last && pairs[last] && url.split(pairs[last]).length <= url.split(last).length - 1) {
      rest = last + rest;
      url = url.slice(0, -1);
      continue;
    }
    return [url, rest];
  }
}

/** Plain text with every web address in it turned into a link that opens in a new tab. */
export function Linkify({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) => {
        // split() with a capture group puts the matches at odd indexes.
        if (i % 2 === 0) return part ? <Fragment key={i}>{part}</Fragment> : null;
        const [url, rest] = trimUrl(part);
        if (!url || url.toLowerCase() === "www.") return <Fragment key={i}>{part}</Fragment>;
        const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        return (
          <Fragment key={i}>
            <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">
              {url}
            </a>
            {rest}
          </Fragment>
        );
      })}
    </>
  );
}
