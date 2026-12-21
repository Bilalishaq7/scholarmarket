import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "a", "blockquote", "br", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6",
  "hr", "img", "li", "p", "pre", "strong", "ul", "ol",
];

export function sanitizeMarkdownHtml(html) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ["alt", "class", "href", "rel", "src", "target"],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["form", "iframe", "math", "object", "script", "style", "svg"],
    FORBID_ATTR: ["style"],
    USE_PROFILES: { html: true },
  });
}
