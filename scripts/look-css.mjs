// Lets one part of a page have another look than the page: <div class="tile look" data-theme="fantasy">.
// scripts/build-css.mjs runs it on the built files, so the sources in styles/themes/ stay as simple as they are.
//   :root,:host { … }                 the values of @theme also go to .look
//   :root[data-theme=x] { … }         the values of a look also go to .look[data-theme=x]
//   :root[data-theme=x] .tile         also reaches .look[data-theme=x] .tile and .tile.look[data-theme=x],
//                                     but nothing in a part with another look
// The specificity of every rule stays the same.

// The elements that can carry .look themselves; only their rules get the third form.
const CARRIER = /\.(?:tile|seat|btn)(?![\w-])|^:where\(\*|^\*/;

// The parts of a selector between separators that are not inside brackets or quotes.
function split(text, isSeparator) {
  const parts = [''];
  let depth = 0;
  let quote = '';
  for (const c of text) {
    if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (!quote && !depth && isSeparator(c)) parts.push(c, ''); else parts[parts.length - 1] += c;
  }
  return parts;
}

// Adds text to a compound, in front of its pseudo-element (:before, ::placeholder).
function add(compound, text) {
  const at = /(?:::[\w-]+|:(?:before|after))(?:\([^)]*\))?$/.exec(compound);
  return at ? compound.slice(0, at.index) + text + at[0] : compound + text;
}

function lookSelector(selector) {
  const m = /^(:where\()?:root\[data-theme=([\w-]+)\](\))?(.*)$/s.exec(selector.trim());
  if (!m) return selector;
  const [, where, id, , rest] = m;
  const zero = (s) => (where ? `:where(${s})` : s); // no specificity, as in the source
  const page = zero(`:is(:root,.look)[data-theme=${id}]`);
  if (!rest) return page;
  if (!/^\s/.test(rest)) throw new Error(`look-css: ${selector} is not a rule for something in the page`);
  const parts = split(rest.trim(), (c) => /[\s>+~]/.test(c));
  const other = `.look:not([data-theme=${id}])`;
  const inside = [...parts.slice(0, -1), add(parts[parts.length - 1], `:not(:where(${other},${other} *))`)];
  const out = [`${page} ${inside.join('')}`];
  if (CARRIER.test(parts[0]) || /^:is\([^)]*\.(?:tile|seat|btn)(?![\w-])/.test(parts[0])) {
    out.push([add(parts[0], zero(`.look[data-theme=${id}]`)), ...parts.slice(1)].join(''));
  }
  return out.join(',');
}

export function lookCss(css) {
  return css
    .replace(/(^|[{};])(:root,:host)\{/g, '$1$2,.look{')
    .replace(/(^|[{};])([^{};]*:root\[data-theme=[^{};]*)\{/g, (_all, before, selectors) =>
      `${before}${split(selectors, (c) => c === ',').filter((s) => s !== ',').map(lookSelector).join(',')}{`);
}
