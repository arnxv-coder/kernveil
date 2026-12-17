/* ============================================================
   RichText — render the tiny markup subset used by seeded copy
   (<b>, <code>, <code class="bad">) as React elements, never raw HTML.
   Anything that is not one of those tags is rendered as plain text.
   ============================================================ */

const TAG_RE = /<(\/?)(b|code)([^>]*)>/gi;
const CLASS_RE = /class\s*=\s*["']([^"']*)["']/i;

function segment(chunk, bold, codeClass, key) {
  if (!chunk) return null;
  if (codeClass !== null) {
    return (
      <code key={key} className={codeClass || undefined}>
        {chunk}
      </code>
    );
  }
  if (bold) return <b key={key}>{chunk}</b>;
  return chunk;
}

export default function RichText({ text = "", className = "" }) {
  const out = [];
  let bold = false;
  let codeClass = null;
  let last = 0;
  let key = 0;
  let match;

  TAG_RE.lastIndex = 0;
  while ((match = TAG_RE.exec(text))) {
    if (match.index > last) {
      out.push(segment(text.slice(last, match.index), bold, codeClass, key++));
    }
    const closing = match[1] === "/";
    const tag = match[2].toLowerCase();
    if (tag === "b") {
      bold = !closing;
    } else if (closing) {
      codeClass = null;
    } else {
      const cls = CLASS_RE.exec(match[3] || "");
      codeClass = cls ? cls[1] : "";
    }
    last = TAG_RE.lastIndex;
  }
  if (last < text.length) {
    out.push(segment(text.slice(last), bold, codeClass, key++));
  }

  return className ? <span className={className}>{out}</span> : <>{out}</>;
}
