// Repairs what word processors, PDFs and email add around pasted contact details.
// Only contact fields are cleaned. Names, descriptions and notes are stored as written.

// Invisible characters that never belong in an address. U+200C/U+200D are left
// to the caller: they carry meaning in several scripts and in emoji.
const INVISIBLE = /[\u00ad\u200b\u2060\ufeff]/g;
const JOINERS = /[\u200c\u200d]/g;
const OPENING = /^[\s"'`\u201c\u201d\u201e\u2018\u2019\u00ab<([]+/;
const CLOSING = /[\s"'`\u201c\u201d\u201e\u2018\u2019\u00bb>.,;:\u2026]/;

export function stripInvisible(value) {
  return String(value ?? "").replace(INVISIBLE, "");
}

/** Trailing punctuation goes; a closing bracket stays when it has an opener. One pass. */
function trimTail(text) {
  const count = (char) => text.split(char).length - 1;
  const unmatched = { ")": count(")") - count("("), "]": count("]") - count("[") };
  let end = text.length;
  while (end > 0) {
    const char = text[end - 1];
    if (unmatched[char] > 0) unmatched[char] -= 1;
    else if (!CLOSING.test(char)) break;
    end -= 1;
  }
  return text.slice(0, end);
}

export function cleanPastedEmail(value) {
  return trimTail(stripInvisible(value).replace(JOINERS, "").replace(OPENING, ""));
}

export function cleanPastedUrl(value) {
  return trimTail(stripInvisible(value).replace(OPENING, ""));
}

/** A read copy for keyword matching. Never store the result. */
export function textForMatching(value) {
  return stripInvisible(value)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u201b]/g, "'")
    .replace(/[\u00a0\u202f\u2007]/g, " ");
}
