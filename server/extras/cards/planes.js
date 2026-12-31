// Planes and phenomena for Planechase, from the card store.
// Only the first word of the type line decides: 'Plane' or 'Phenomenon'.
'use strict';

function planesOf(store) {
  if (!store || typeof store.planes !== 'function') return [];
  let rows;
  try {
    rows = store.planes();
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const type = typeof row.type === 'string' ? row.type : '';
    let kind = '';
    if (type.startsWith('Plane')) kind = 'plane';
    else if (type.startsWith('Phenomenon')) kind = 'phenomenon';
    else continue;
    const id = typeof row.id === 'string' ? row.id : '';
    if (!id || seen.has(id)) continue;
    const name = typeof row.name === 'string' ? row.name : '';
    // MTGJSON does not mark two joke planes as funny; they end in " (Plane)".
    if (name.endsWith(' (Plane)')) continue;
    seen.add(id);
    out.push({ id, name, kind });
  }
  return out;
}

module.exports = { planesOf };
