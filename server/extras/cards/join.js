// Joining German faces onto Scryfall cards in a 'both' run. Pure
// helpers, shared by the server worker and the phone worker.
'use strict';

// German faces of one MTGJSON card, kept by id only. The English face
// name stays, so a Scryfall face can be matched by name; the order
// stays, so equal face counts can fall back to position.
function rememberGerman(germanById, card) {
  if (!card || germanById.has(card.id)) return;
  germanById.set(card.id, (Array.isArray(card.faces) ? card.faces : []).map((face) => ({
    name: face && typeof face.name === 'string' ? face.name : '',
    de: face && face.de && typeof face.de === 'object' ? face.de : null,
  })));
}

function joinGerman(card, germanById) {
  const entries = germanById.get(card.id);
  if (!entries) return card;
  const sameCount = entries.length === card.faces.length;
  card.faces = card.faces.map((face, index) => {
    let de = null;
    const byName = entries.find((entry) => entry.de && entry.name === face.name);
    if (byName) de = byName.de;
    else if (sameCount && entries[index] && entries[index].de) de = entries[index].de;
    return de ? { ...face, de } : face;
  });
  return card;
}

module.exports = { rememberGerman, joinGerman };
