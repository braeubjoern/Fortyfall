// The 400 player avatars: four sets of 100, one for each look (public/themes.js). Each is a creature with a thing, and also
// a player name, so a suggested name comes with its own avatar: "Wooden Spoon Sponge" / "Schwamm mit Kochlöffel". Within a
// set no creature and no thing comes twice. Each one also has a hurt picture for players below 30 % of their starting life.
// An avatar is always drawn in the style of its own set, whatever look the page has.
//
// This file: ids and names, the helpers the sets draw with, and the painted style (fantasy). The drawings are in
// public/avatars/<look>.js, and a page loads a set when it shows the first avatar of it. The other styles are in
// public/avatar-styles.js. The server and the phone app's core only need the ids and names from here.
// viewBox 0 0 100 100, the creature around x = 42, the thing at the right.
(() => {
  // ---------- shape helpers: [tag, attributes, role]
  // Roles: any palette key (main, light, dark, accent, x1, …), plus white, eye, nose, blush, glow,
  // line (ink stroke only), thick (outlined coloured stroke) and hole (background colour).
  const P = (d, r = 'main') => ['path', { d }, r];
  const C = (cx, cy, rr, r = 'main') => ['circle', { cx, cy, r: rr }, r];
  const E = (cx, cy, rx, ry, r = 'main') => ['ellipse', { cx, cy, rx, ry }, r];
  const L = (d) => ['path', { d }, 'line'];
  const T = (d, r = 'main') => ['path', { d }, `thick:${r}`];
  const G = (transform, children) => ['g', { transform }, children];
  // Mirror an absolute path (M L Q C Z only) around the face's centre line x = 42.
  const mir = (d) => {
    let i = 0;
    return d.replace(/([A-Za-z])|(-?\d*\.?\d+)/g, (m, c, n) => {
      if (c) { i = 0; return c; }
      return i++ % 2 === 0 ? String(+(84 - Number(n)).toFixed(2)) : n;
    });
  };
  const PP = (d, r) => [P(d, r), P(mir(d), r)];
  const CC = (x, y, rr, r) => [C(x, y, rr, r), C(84 - x, y, rr, r)];
  const EE = (x, y, rx, ry, r) => [E(x, y, rx, ry, r), E(84 - x, y, rx, ry, r)];
  const eyes = (y = 46, dx = 8, r = 2.9) => [C(42 - dx, y, r, 'eye'), C(42 + dx, y, r, 'eye')];
  const bigEyes = (y, dx, r = 4.2) => [C(42 - dx, y, r, 'white'), C(42 + dx, y, r, 'white'),
    C(42 - dx + 0.5, y + 0.4, r * 0.55, 'eye'), C(42 + dx - 0.5, y + 0.4, r * 0.55, 'eye')];
  const blush = (y = 55, dx = 15) => [E(42 - dx, y, 3, 2, 'blush'), E(42 + dx, y, 3, 2, 'blush')];
  const smile = (y = 61, w = 4) => ['path', { d: `M${42 - w} ${y} Q42 ${y + 3} ${42 + w} ${y}` }, 'smile'];
  const BODY = (r = 'main') => P('M12 100 Q14 76 42 71 Q70 76 72 100 Z', r);
  const NECKBODY = (r = 'main') => P('M12 100 Q14 80 31 76 L33 60 L51 60 L53 76 Q70 80 72 100 Z', r);
  const whiskers = L('M30 57 L20 55 M30 60 L20 61 M54 57 L64 55 M54 60 L64 61');
  const star = (cx, cy, R, r, n = 5, rot = -90) => {
    let d = '';
    for (let k = 0; k < n * 2; k++) {
      const a = ((rot + (k * 180) / n) * Math.PI) / 180;
      const rr = k % 2 ? r : R;
      d += `${k ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)} `;
    }
    return d + 'Z';
  };
  // A bar of width w from (x1,y1) to (x2,y2), for handles and sticks.
  const bar = (x1, y1, x2, y2, w, r = 'main') => {
    const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
    const f = (v) => v.toFixed(1);
    return P(`M${f(x1 + nx)} ${f(y1 + ny)} L${f(x2 + nx)} ${f(y2 + ny)} L${f(x2 - nx)} ${f(y2 - ny)} L${f(x1 - nx)} ${f(y1 - ny)} Z`, r);
  };

  // Paws, by type, at x/y (the animal's palette; role from the animal's pawRole).
  const PAWS = {
    paw: (x, y, r) => [E(x, y, 6.5, 5.5, r)],
    claws: (x, y, r) => [E(x, y, 6.5, 5.5, r), L(`M${x - 3} ${y - 5} l-1 -4 M${x} ${y - 5.5} l0 -4 M${x + 3} ${y - 5} l1 -4`)],
    hoof: (x, y, r) => [E(x, y, 6, 5.5, r), P(`M${x - 5} ${y + 2} Q${x} ${y + 6} ${x + 5} ${y + 2} L${x + 5} ${y + 4} Q${x} ${y + 8} ${x - 5} ${y + 4} Z`, 'dark')],
    wing: (x, y, r) => [P(`M${x - 10} ${y + 5} Q${x - 6} ${y - 8} ${x + 5} ${y - 6} Q${x + 7} ${y} ${x + 3} ${y + 5} L${x} ${y + 3} L${x - 2} ${y + 7} L${x - 5} ${y + 5} Z`, r)],
    fin: (x, y, r) => [P(`M${x - 8} ${y + 6} Q${x - 6} ${y - 6} ${x + 6} ${y - 6} Q${x + 6} ${y + 2} ${x - 8} ${y + 6} Z`, r)],
    claw: (x, y, r) => [P(`M${x - 6} ${y + 6} Q${x - 9} ${y - 4} ${x - 2} ${y - 8} L${x + 1} ${y - 2} L${x + 7} ${y - 7} Q${x + 9} ${y + 4} ${x - 6} ${y + 6} Z`, r)],
    bug: (x, y) => [C(x, y, 4.2, 'dark')],
    tentacle: (x, y, r) => [P(`M${x - 6} ${y + 10} Q${x - 8} ${y - 4} ${x + 2} ${y - 6} Q${x + 8} ${y - 6} ${x + 6} ${y} Q${x + 2} ${y - 1} ${x + 1} ${y + 2} Q${x} ${y + 6} ${x + 2} ${y + 10} Z`, r), C(x - 2, y + 3, 1.2, 'light')],
  };
  // Shapes put at x/y, turned and scaled.
  const put = (x, y, deg, s, shapes) => G(`translate(${x} ${y})${deg ? ` rotate(${deg})` : ''}${s !== 1 ? ` scale(${s})` : ''}`, shapes);
  const FLAME = (s = 1) => [P(`M${-8 * s} 0 Q${-10 * s} ${-12 * s} ${-2 * s} ${-20 * s} Q${-2 * s} ${-12 * s} ${4 * s} ${-12 * s} Q${2 * s} ${-20 * s} ${10 * s} ${-26 * s} Q${8 * s} ${-16 * s} ${13 * s} ${-10 * s} Q${16 * s} ${2 * s} ${3 * s} ${4 * s} Q${-6 * s} ${4 * s} ${-8 * s} 0 Z`, 'accent'),
    P(`M${-3 * s} ${-2 * s} Q${-4 * s} ${-8 * s} ${1 * s} ${-12 * s} Q${2 * s} ${-7 * s} ${5 * s} ${-6 * s} Q${6 * s} ${-10 * s} ${9 * s} ${-12 * s} Q${10 * s} ${-4 * s} ${8 * s} 0 Q${2 * s} ${3 * s} ${-3 * s} ${-2 * s} Z`, 'light')];
  const sparkle = (x, y, k = 1, r = 'light') => P(`M${x} ${y - 4 * k} l${k} ${3 * k} l${3 * k} ${k} l${-3 * k} ${k} l${-k} ${3 * k} l${-k} ${-3 * k} l${-3 * k} ${-k} l${3 * k} ${-k} Z`, r);
  const note = (x, y, k = 1) => [C(x, y, 1.5 * k, 'gold'), P(`M${x + 1.3 * k} ${y} L${x + 1.3 * k} ${y - 6 * k} L${x + 4 * k} ${y - 4.5 * k}`, 'fx')];
  const notes = (x, y) => [...note(x, y), ...note(x + 7, y - 7, 0.8)];
  const steam = (x, y) => [P(`M${x} ${y} q-3 -4 0 -8 q3 -4 0 -8`, 'pale'), P(`M${x + 5} ${y - 2} q-3 -4 0 -8 q3 -4 0 -8`, 'pale')];
  const bubbles = (pts) => pts.map(([x, y, r]) => C(x, y, r, 'bubble'));
  const f1 = (v) => +v.toFixed(1);
  // A path moved by dx/dy and scaled by k around 0/0. Small letters are relative: only scaled.
  const movePath = (d, dx, dy, k) => {
    let cmd = '', i = 0;
    return d.replace(/([A-Za-z])|(-?\d*\.?\d+)/g, (m, c, n) => {
      if (c) { cmd = c; i = 0; return c; }
      const j = i++, rel = cmd === cmd.toLowerCase();
      if (cmd === 'A' || cmd === 'a') { const a = j % 7; return a < 2 ? f1(n * k) : a < 5 ? n : f1(n * k + (rel ? 0 : a === 5 ? dx : dy)); }
      const y = cmd === 'V' || cmd === 'v' || (cmd !== 'H' && cmd !== 'h' && j % 2);
      return f1(n * k + (rel ? 0 : y ? dy : dx));
    });
  };
  const moveShape = ([tag, at, role], dx, dy, k) => {
    if (tag === 'g') return G(`translate(${dx} ${dy}) scale(${k}) ${at.transform}`, role);
    if (tag === 'path') return [tag, { ...at, d: movePath(at.d, dx, dy, k) }, role];
    const out = { ...at, cx: f1(at.cx * k + dx), cy: f1(at.cy * k + dy) };
    for (const n of ['r', 'rx', 'ry']) if (n in at) out[n] = f1(at[n] * k);
    return [tag, out, role];
  };
  // Every creature may say at: [dx, dy, k]: it is drawn around x = 42 (where the mirror helpers work) and then moved.
  const place = ({ at, ...c }) => {
    if (!at) return c;
    const [dx, dy = 0, k = 1] = at;
    const point = (p) => p && [p[0] * k + dx, p[1] * k + dy, ...p.slice(2).map((v) => v * k)];
    return { ...c, head: point(c.head), top: point(c.top), mouth: point(c.mouth), neck: c.neck && c.neck * k + dy, shapes: c.shapes.map((s) => moveShape(s, dx, dy, k)) };
  };
  const R = (x, y, w, h, r) => P(`M${x} ${y} L${f1(x + w)} ${y} L${f1(x + w)} ${f1(y + h)} L${x} ${f1(y + h)} Z`, r);
  // round corners of radius q
  const RR = (x, y, w, h, q, r) => { const X = f1(x + w), Y = f1(y + h); return P(`M${f1(x + q)} ${y} L${f1(X - q)} ${y} Q${X} ${y} ${X} ${f1(y + q)} L${X} ${f1(Y - q)} Q${X} ${Y} ${f1(X - q)} ${Y} L${f1(x + q)} ${Y} Q${x} ${Y} ${x} ${f1(Y - q)} L${x} ${f1(y + q)} Q${x} ${y} ${f1(x + q)} ${y} Z`, r); };
  // a ring with a real hole
  const O = (x, y, a, b, r = 'main') => ['path', { d: `M${x} ${f1(y - a)} A${a} ${a} 0 1 1 ${x - 0.1} ${f1(y - a)} Z M${x} ${f1(y - b)} A${b} ${b} 0 1 0 ${x + 0.1} ${f1(y - b)} Z`, 'fill-rule': 'evenodd' }, r];
  // white eyes with a pupil: at x, or at each x of a list
  const W = (xs, y, r, px = 0, k = 0.55) => [xs].flat().flatMap((x) => [C(x, y, r, 'white'), C(f1(x + px), f1(y + r * 0.1), f1(r * k), 'eye')]);
  const sm = (x, y, w = 5, h = 3) => ['path', { d: `M${x - w} ${y} Q${x} ${y + h} ${x + w} ${y}` }, 'smile'];
  // n shapes around a point: f(angle in degrees, x, y)
  const around = (n, x, y, q, f, from = -90) => Array.from({ length: n }, (_, i) => { const a = from + (360 * i) / n, t = (a * Math.PI) / 180; return f(a, f1(x + Math.cos(t) * q), f1(y + Math.sin(t) * q)); }).flat();
  const HELPERS = { P, C, E, L, T, PP, CC, EE, eyes, bigEyes, blush, smile, BODY, NECKBODY, whiskers, star, bar, put, sparkle, bubbles, FLAME, notes, steam, R, RR, O, W, sm, around };

  // ---------- the sets: [id (creature-thing), English name, German name]
  const NAMES = {
    woodcut: [
      ['hare-pocketwatch', 'Pocket Watch Hare', 'Hase mit Taschenuhr'],
      ['boar-menhir', 'Menhir Boar', 'Wildschwein mit Hinkelstein'],
      ['swallow-coconut', 'Coconut Swallow', 'Schwalbe mit Kokosnuss'],
      ['rat-souppot', 'Soup Pot Rat', 'Ratte mit Suppentopf'],
      ['duck-scales', 'Scales Duck', 'Ente mit Balkenwaage'],
      ['snail-lance', 'Lance Snail', 'Schnecke mit Turnierlanze'],
      ['wolpertinger-beerstein', 'Beer Stein Wolpertinger', 'Wolpertinger mit Bierkrug'],
      ['raven-quill', 'Quill Raven', 'Rabe mit Schreibfeder'],
      ['fox-lute', 'Lute Fox', 'Fuchs mit Laute'],
      ['mandrake-spade', 'Spade Mandrake', 'Alraune mit Spaten'],
      ['salamander-bellows', 'Bellows Salamander', 'Salamander mit Blasebalg'],
      ['bear-beehive', 'Beehive Bear', 'Bär mit Bienenkorb'],
      ['basilisk-handmirror', 'Hand Mirror Basilisk', 'Basilisk mit Handspiegel'],
      ['stag-huntinghorn', 'Hunting Horn Stag', 'Hirsch mit Jagdhorn'],
      ['wolf-nightcap', 'Nightcap Wolf', 'Wolf mit Schlafmütze'],
      ['goose-goldenegg', 'Golden Egg Goose', 'Gans mit goldenem Ei'],
      ['donkey-floursack', 'Flour Sack Donkey', 'Esel mit Mehlsack'],
      ['rooster-weathervane', 'Weather Vane Rooster', 'Hahn mit Wetterfahne'],
      ['cat-boots', 'Boots Cat', 'Katze mit Stiefeln'],
      ['dog-drum', 'Drum Dog', 'Hund mit Trommel'],
      ['hedgehog-apple', 'Apple Hedgehog', 'Igel mit Apfel'],
      ['frog-goldenball', 'Golden Ball Frog', 'Frosch mit Goldkugel'],
      ['owl-hourglass', 'Hourglass Owl', 'Eule mit Sanduhr'],
      ['mole-pickaxe', 'Pickaxe Mole', 'Maulwurf mit Spitzhacke'],
      ['badger-woodenbarrel', 'Wooden Barrel Badger', 'Dachs mit Holzfass'],
      ['beaver-handsaw', 'Handsaw Beaver', 'Biber mit Handsäge'],
      ['squirrel-nutcracker', 'Nutcracker Squirrel', 'Eichhörnchen mit Nussknacker'],
      ['mouse-candle', 'Candle Mouse', 'Maus mit Kerze'],
      ['ox-plough', 'Plough Ox', 'Ochse mit Pflug'],
      ['ram-millstone', 'Millstone Ram', 'Widder mit Mühlstein'],
      ['goat-cabbage', 'Cabbage Goat', 'Ziege mit Kohlkopf'],
      ['pig-cloverleaf', 'Cloverleaf Pig', 'Schwein mit Kleeblatt'],
      ['sheep-woolshears', 'Wool Shears Sheep', 'Schaf mit Wollschere'],
      ['horse-horseshoe', 'Horseshoe Horse', 'Pferd mit Hufeisen'],
      ['spider-spinningwheel', 'Spinning Wheel Spider', 'Spinne mit Spinnrad'],
      ['honeybee-waxseal', 'Wax Seal Honeybee', 'Biene mit Wachssiegel'],
      ['ant-wickerbasket', 'Wicker Basket Ant', 'Ameise mit Weidenkorb'],
      ['grasshopper-fiddle', 'Fiddle Grasshopper', 'Heuschrecke mit Fiedel'],
      ['stork-bundle', 'Bundle Stork', 'Storch mit Bündel'],
      ['magpie-silverspoon', 'Silver Spoon Magpie', 'Elster mit Silberlöffel'],
      ['heron-fishtrap', 'Fish Trap Heron', 'Reiher mit Fischreuse'],
      ['crane-cobblestone', 'Cobblestone Crane', 'Kranich mit Pflasterstein'],
      ['doubleeagle-sceptre', 'Sceptre Double Eagle', 'Doppeladler mit Zepter'],
      ['lion-banner', 'Banner Lion', 'Löwe mit Banner'],
      ['elephant-castletower', 'Castle Tower Elephant', 'Elefant mit Burgturm'],
      ['camel-carpet', 'Carpet Camel', 'Kamel mit Teppich'],
      ['monkey-jugglingballs', 'Juggling Ball Monkey', 'Affe mit Jonglierbällen'],
      ['porcupine-arrows', 'Arrow Porcupine', 'Stachelschwein mit Pfeilen'],
      ['weasel-eggbasket', 'Egg Basket Weasel', 'Wiesel mit Eierkorb'],
      ['marten-rooftile', 'Roof Tile Marten', 'Marder mit Dachziegel'],
      ['otter-washtub', 'Washtub Otter', 'Otter mit Waschzuber'],
      ['lynx-spectacles', 'Spectacles Lynx', 'Luchs mit Brille'],
      ['hamster-earofwheat', 'Ear of Wheat Hamster', 'Hamster mit Kornähre'],
      ['dormouse-chamberpot', 'Chamber Pot Dormouse', 'Siebenschläfer mit Nachttopf'],
      ['shrew-sewingneedle', 'Sewing Needle Shrew', 'Spitzmaus mit Nähnadel'],
      ['bat-churchbell', 'Church Bell Bat', 'Fledermaus mit Kirchenglocke'],
      ['toad-mortar', 'Mortar Toad', 'Kröte mit Mörser'],
      ['viper-salvejar', 'Salve Jar Viper', 'Viper mit Salbentiegel'],
      ['dragonfly-spindle', 'Spindle Dragonfly', 'Libelle mit Spindel'],
      ['stagbeetle-pincers', 'Pincers Stag Beetle', 'Hirschkäfer mit Kneifzange'],
      ['butterfly-paintbrush', 'Paintbrush Butterfly', 'Schmetterling mit Pinsel'],
      ['cricket-hurdygurdy', 'Hurdy-Gurdy Cricket', 'Grille mit Drehleier'],
      ['scorpion-dicecup', 'Dice Cup Scorpion', 'Skorpion mit Würfelbecher'],
      ['earthworm-carrot', 'Carrot Earthworm', 'Regenwurm mit Karotte'],
      ['cuckoo-birdsnest', "Bird's Nest Cuckoo", 'Kuckuck mit Vogelnest'],
      ['woodpecker-chisel', 'Chisel Woodpecker', 'Specht mit Stechbeitel'],
      ['nightingale-sheetmusic', 'Sheet Music Nightingale', 'Nachtigall mit Notenblatt'],
      ['peacock-foldingfan', 'Folding Fan Peacock', 'Pfau mit Fächer'],
      ['hen-floursieve', 'Flour Sieve Hen', 'Henne mit Mehlsieb'],
      ['dove-olivebranch', 'Olive Branch Dove', 'Taube mit Ölzweig'],
      ['kingfisher-inkwell', 'Inkwell Kingfisher', 'Eisvogel mit Tintenfass'],
      ['jackdaw-keyring', 'Key Ring Jackdaw', 'Dohle mit Schlüsselbund'],
      ['manticore-thimble', 'Thimble Manticore', 'Mantikor mit Fingerhut'],
      ['bonnacon-firebucket', 'Fire Bucket Bonnacon', 'Bonnacon mit Löscheimer'],
      ['tatzelwurm-butterchurn', 'Butter Churn Tatzelwurm', 'Tatzelwurm mit Butterfass'],
      ['lindworm-anvil', 'Anvil Lindworm', 'Lindwurm mit Amboss'],
      ['krampus-sleighbells', 'Sleigh Bell Krampus', 'Krampus mit Schellen'],
      ['gnome-cobblerhammer', "Cobbler's Hammer Gnome", 'Wichtel mit Schusterhammer'],
      ['scarecrow-pitchfork', 'Pitchfork Scarecrow', 'Vogelscheuche mit Heugabel'],
      ['moonface-ladder', 'Ladder Moon Face', 'Mondgesicht mit Leiter'],
      ['sunface-sundial', 'Sundial Sun Face', 'Sonnengesicht mit Sonnenuhr'],
      ['windface-windmill', 'Windmill Wind Face', 'Windgesicht mit Windmühle'],
      ['greenman-wreath', 'Wreath Green Man', 'Grüner Mann mit Kranz'],
      ['seamonk-handbell', 'Handbell Sea Monk', 'Seemönch mit Handglocke'],
      ['blemmye-featherhat', 'Feather Hat Blemmye', 'Blemmyer mit Federhut'],
      ['sciapod-sandal', 'Sandal Sciapod', 'Skiapode mit Sandale'],
      ['satyr-panpipes', 'Panpipe Satyr', 'Satyr mit Panflöte'],
      ['hyena-bone', 'Bone Hyena', 'Hyäne mit Knochen'],
      ['crocodile-handkerchief', 'Handkerchief Crocodile', 'Krokodil mit Taschentuch'],
      ['tortoise-walkingstick', 'Walking Stick Tortoise', 'Schildkröte mit Wanderstab'],
      ['crow-cheesewedge', 'Cheese Wedge Crow', 'Krähe mit Käseecke'],
      ['rhino-printingblock', 'Printing Block Rhino', 'Nashorn mit Druckstock'],
      ['ostrich-ironnail', 'Iron Nail Ostrich', 'Strauß mit Eisennagel'],
      ['flea-magnifyingglass', 'Magnifying Glass Flea', 'Floh mit Lupe'],
      ['silkworm-threadspool', 'Thread Spool Silkworm', 'Seidenraupe mit Garnrolle'],
      ['partridge-pear', 'Pear Partridge', 'Rebhuhn mit Birne'],
      ['polecat-pomander', 'Pomander Polecat', 'Iltis mit Duftkugel'],
      ['falcon-leatherglove', 'Leather Glove Falcon', 'Falke mit Lederhandschuh'],
      ['pheasant-pie', 'Pie Pheasant', 'Fasan mit Pastete'],
      ['hoopoe-playingcard', 'Playing Card Hoopoe', 'Wiedehopf mit Spielkarte'],
    ],
    fantasy: [
      ['ogre-onion', 'Onion Ogre', 'Oger mit Zwiebel'],
      ['goblin-goldring', 'Gold Ring Goblin', 'Goblin mit Goldring'],
      ['cow-halberd', 'Halberd Cow', 'Kuh mit Hellebarde'],
      ['snowyowl-letter', 'Letter Snowy Owl', 'Schneeeule mit Brief'],
      ['werewolf-coinpouch', 'Coin Pouch Werewolf', 'Werwolf mit Münzbeutel'],
      ['dragon-spellbook', 'Spellbook Dragon', 'Drache mit Zauberbuch'],
      ['unicorn-runesword', 'Rune Sword Unicorn', 'Einhorn mit Runenschwert'],
      ['toadstool-oakstaff', 'Oak Staff Toadstool', 'Fliegenpilz mit Eichenstab'],
      ['griffin-roundshield', 'Round Shield Griffin', 'Greif mit Rundschild'],
      ['skeleton-scythe', 'Scythe Skeleton', 'Skelett mit Sense'],
      ['cyclops-crystalball', 'Crystal Ball Cyclops', 'Zyklop mit Kristallkugel'],
      ['phoenix-magicwand', 'Magic Wand Phoenix', 'Phönix mit Zauberstab'],
      ['treespirit-lantern', 'Lantern Tree Spirit', 'Baumgeist mit Laterne'],
      ['imp-potion', 'Potion Imp', 'Teufelchen mit Zaubertrank'],
      ['troll-club', 'Club Troll', 'Troll mit Keule'],
      ['fairy-harp', 'Harp Fairy', 'Fee mit Harfe'],
      ['elf-longbow', 'Longbow Elf', 'Elf mit Langbogen'],
      ['dwarf-warhammer', 'War Hammer Dwarf', 'Zwerg mit Kriegshammer'],
      ['orc-morningstar', 'Morning Star Orc', 'Ork mit Morgenstern'],
      ['halfling-mushroombasket', 'Mushroom Basket Halfling', 'Halbling mit Pilzkorb'],
      ['minotaur-battleaxe', 'Battle Axe Minotaur', 'Minotaurus mit Streitaxt'],
      ['centaur-spear', 'Spear Centaur', 'Zentaur mit Speer'],
      ['gorgon-stonerose', 'Stone Rose Gorgon', 'Gorgone mit Steinrose'],
      ['harpy-feathercloak', 'Feather Cloak Harpy', 'Harpyie mit Federmantel'],
      ['hydra-threehats', 'Three-Hat Hydra', 'Hydra mit drei Hüten'],
      ['golem-runestone', 'Runestone Golem', 'Golem mit Runenstein'],
      ['gargoyle-candelabra', 'Candelabra Gargoyle', 'Wasserspeier mit Kandelaber'],
      ['mimic-oldkey', 'Old Key Mimic', 'Truhenmonster mit Schlüssel'],
      ['pegasus-thunderbolt', 'Thunderbolt Pegasus', 'Pegasus mit Donnerkeil'],
      ['cerberus-spikedcollar', 'Spiked Collar Cerberus', 'Zerberus mit Stachelhalsband'],
      ['wyvern-dragonegg', 'Dragon Egg Wyvern', 'Wyvern mit Drachenei'],
      ['foxspirit-spiritmask', 'Spirit Mask Fox Spirit', 'Fuchsgeist mit Geistermaske'],
      ['chimera-flail', 'Flail Chimera', 'Chimäre mit Kriegsflegel'],
      ['ghost-rattlingchain', 'Rattling Chain Ghost', 'Gespenst mit Rasselkette'],
      ['vampire-rubyamulet', 'Ruby Amulet Vampire', 'Vampir mit Rubinamulett'],
      ['zombie-gravestone', 'Gravestone Zombie', 'Zombie mit Grabstein'],
      ['mummy-scarab', 'Scarab Mummy', 'Mumie mit Skarabäus'],
      ['lich-soulstone', 'Soulstone Lich', 'Lich mit Seelenstein'],
      ['banshee-silvercomb', 'Silver Comb Banshee', 'Banshee mit Silberkamm'],
      ['genie-magiclamp', 'Magic Lamp Genie', 'Dschinn mit Wunderlampe'],
      ['sphinx-riddlescroll', 'Riddle Scroll Sphinx', 'Sphinx mit Rätselrolle'],
      ['firespirit-brazier', 'Brazier Fire Spirit', 'Feuergeist mit Kohlenbecken'],
      ['icegiant-frostblade', 'Frost Blade Ice Giant', 'Eisriese mit Frostklinge'],
      ['giant-boulder', 'Boulder Giant', 'Riese mit Felsbrocken'],
      ['pixie-fairydust', 'Fairy Dust Pixie', 'Pixie mit Feenstaub'],
      ['wisp-signpost', "Signpost Will-o'-the-Wisp", 'Irrlicht mit Wegweiser'],
      ['kobold-roundbomb', 'Round Bomb Kobold', 'Kobold mit Kugelbombe'],
      ['naga-daggers', 'Dagger Naga', 'Naga mit Dolchen'],
      ['dryad-acorn', 'Acorn Dryad', 'Dryade mit Eichel'],
      ['panther-throwingstar', 'Throwing Star Panther', 'Panther mit Wurfstern'],
      ['tiger-katana', 'Katana Tiger', 'Tiger mit Katana'],
      ['ferret-crossbow', 'Crossbow Ferret', 'Frettchen mit Armbrust'],
      ['polarbear-warhorn', 'War Horn Polar Bear', 'Eisbär mit Kriegshorn'],
      ['moose-runedrum', 'Rune Drum Moose', 'Elch mit Runentrommel'],
      ['yak-incensebowl', 'Incense Bowl Yak', 'Yak mit Räucherschale'],
      ['eagle-javelin', 'Javelin Eagle', 'Adler mit Wurfspeer'],
      ['beardedvulture-bonedice', 'Bone Dice Bearded Vulture', 'Bartgeier mit Knochenwürfeln'],
      ['chameleon-magiccloak', 'Magic Cloak Chameleon', 'Chamäleon mit Tarnmantel'],
      ['sloth-sleepingdraught', 'Sleeping Draught Sloth', 'Faultier mit Schlaftrunk'],
      ['lemur-tarotcards', 'Tarot Card Lemur', 'Lemur mit Tarotkarten'],
      ['flamingo-rapier', 'Rapier Flamingo', 'Flamingo mit Rapier'],
      ['redpanda-paperlantern', 'Paper Lantern Red Panda', 'Roter Panda mit Lampion'],
      ['koala-healingherb', 'Healing Herb Koala', 'Koala mit Heilkraut'],
      ['panda-bamboostaff', 'Bamboo Staff Panda', 'Panda mit Bambusstab'],
      ['hippo-breastplate', 'Breastplate Hippo', 'Nilpferd mit Brustpanzer'],
      ['gorilla-gauntlet', 'Gauntlet Gorilla', 'Gorilla mit Panzerhandschuh'],
      ['lizardfolk-blowpipe', 'Blowpipe Lizard Folk', 'Echsenmensch mit Blasrohr'],
      ['treefrog-poisonvial', 'Poison Vial Tree Frog', 'Baumfrosch mit Giftphiole'],
      ['rhinobeetle-knighthelmet', "Knight's Helmet Rhino Beetle", 'Nashornkäfer mit Ritterhelm'],
      ['moth-starchart', 'Star Chart Moth', 'Motte mit Sternenkarte'],
      ['firefly-lightrune', 'Light Rune Firefly', 'Glühwürmchen mit Lichtrune'],
      ['hellhound-flamesword', 'Flame Sword Hellhound', 'Höllenhund mit Flammenklinge'],
      ['nightmare-sleepsand', 'Sleep Sand Nightmare', 'Nachtmahr mit Schlafsand'],
      ['snowleopard-icestaff', 'Ice Staff Snow Leopard', 'Schneeleopard mit Eisstab'],
      ['caterpillar-elixir', 'Elixir Caterpillar', 'Raupe mit Elixier'],
      ['hauntedarmour-greatsword', 'Greatsword Haunted Armour', 'Spukrüstung mit Zweihänder'],
      ['homunculus-glassflask', 'Glass Flask Homunculus', 'Homunkulus mit Glaskolben'],
      ['qilin-jadeorb', 'Jade Orb Qilin', 'Qilin mit Jadekugel'],
      ['yeti-snowglobe', 'Snow Globe Yeti', 'Yeti mit Schneekugel'],
      ['raccoon-grapplinghook', 'Grappling Hook Raccoon', 'Waschbär mit Wurfhaken'],
      ['meerkat-throwingknife', 'Throwing Knife Meerkat', 'Erdmännchen mit Wurfmesser'],
      ['kangaroo-boomerang', 'Boomerang Kangaroo', 'Känguru mit Bumerang'],
      ['armadillo-chainmail', 'Chain Mail Armadillo', 'Gürteltier mit Kettenhemd'],
      ['anteater-wizardhat', 'Wizard Hat Anteater', 'Ameisenbär mit Zauberhut'],
      ['capybara-crown', 'Crown Capybara', 'Capybara mit Krone'],
      ['llama-magicflute', 'Magic Flute Llama', 'Lama mit Zauberflöte'],
      ['zebra-chessboard', 'Chessboard Zebra', 'Zebra mit Schachbrett'],
      ['giraffe-magicbean', 'Magic Bean Giraffe', 'Giraffe mit Zauberbohne'],
      ['toucan-philosophersstone', "Philosopher's Stone Toucan", 'Tukan mit Stein der Weisen'],
      ['parrot-mandolin', 'Mandolin Parrot', 'Papagei mit Mandoline'],
      ['hummingbird-lovearrow', 'Love Arrow Hummingbird', 'Kolibri mit Liebespfeil'],
      ['dodo-timeamulet', 'Time Amulet Dodo', 'Dodo mit Zeitamulett'],
      ['mammoth-batteringram', 'Battering Ram Mammoth', 'Mammut mit Rammbock'],
      ['sabretooth-torch', 'Torch Sabre-Tooth', 'Säbelzahntiger mit Fackel'],
      ['pumpkinspirit-witchbroom', "Witch's Broom Pumpkin Spirit", 'Kürbisgeist mit Hexenbesen'],
      ['cactusspirit-slingshot', 'Slingshot Cactus Spirit', 'Kaktusgeist mit Schleuder'],
      ['snowman-iceaxe', 'Ice Axe Snowman', 'Schneemann mit Eisaxt'],
      ['lavatroll-smithtongs', "Smith's Tongs Lava Troll", 'Lavatroll mit Schmiedezange'],
      ['cloudspirit-rainstaff', 'Rain Staff Cloud Spirit', 'Wolkengeist mit Regenstab'],
      ['shadowspirit-sickle', 'Sickle Shadow Spirit', 'Schattengeist mit Sichel'],
    ],
    collective: [
      ['greyalien-towel', 'Towel Grey Alien', 'Graues Alien mit Handtuch'],
      ['labrobot-cake', 'Cake Lab Robot', 'Laborroboter mit Torte'],
      ['sweeperrobot-seedling', 'Seedling Sweeper Robot', 'Kehrroboter mit Setzling'],
      ['electricsheep-dreamdevice', 'Dream Device Electric Sheep', 'Elektroschaf mit Traumgerät'],
      ['mutantbass-laser', 'Laser Mutant Bass', 'Mutantenbarsch mit Laser'],
      ['flymutant-teleporter', 'Teleporter Fly Mutant', 'Fliegenmutant mit Teleporter'],
      ['mantisalien-laserrifle', 'Laser Rifle Mantis Alien', 'Mantisalien mit Lasergewehr'],
      ['cyborgcat-scanner', 'Scanner Cyborg Cat', 'Cyborg-Katze mit Scanner'],
      ['jarbrain-joystick', 'Joystick Jar Brain', 'Hirn im Glas mit Joystick'],
      ['tardigrade-jetpack', 'Jetpack Tardigrade', 'Bärtierchen mit Jetpack'],
      ['robotdog-radiodish', 'Radio Dish Robot Dog', 'Roboterhund mit Funkschüssel'],
      ['slimealien-testtube', 'Test Tube Slime Alien', 'Schleimalien mit Reagenzglas'],
      ['robotknight-lasersword', 'Laser Sword Robot Knight', 'Blechritter mit Laserschwert'],
      ['threeeyedalien-hologram', 'Hologram Three-Eyed Alien', 'Dreiaugenalien mit Hologramm'],
      ['spacechimp-pipewrench', 'Pipe Wrench Space Chimp', 'Weltraumaffe mit Rohrzange'],
      ['eyedrone-searchlight', 'Searchlight Eye Drone', 'Augendrohne mit Scheinwerfer'],
      ['repairrobot-solderingiron', 'Soldering Iron Repair Robot', 'Flickroboter mit Lötkolben'],
      ['vacuumrobot-dustbag', 'Dust Bag Vacuum Robot', 'Saugroboter mit Staubbeutel'],
      ['chefrobot-nutrientpaste', 'Nutrient Paste Chef Robot', 'Kochroboter mit Nährpaste'],
      ['miningrobot-laserdrill', 'Laser Drill Mining Robot', 'Minenroboter mit Laserbohrer'],
      ['medicrobot-injector', 'Injector Medic Robot', 'Arztroboter mit Injektor'],
      ['guardrobot-shockbaton', 'Shock Baton Guard Robot', 'Wachroboter mit Schockstab'],
      ['mailrobot-datacube', 'Data Cube Mail Robot', 'Postroboter mit Datenwürfel'],
      ['gardenrobot-uvlamp', 'UV Lamp Garden Robot', 'Gartenroboter mit UV-Lampe'],
      ['dancerobot-synthesizer', 'Synthesizer Dance Robot', 'Tanzroboter mit Synthesizer'],
      ['chessrobot-logicchip', 'Logic Chip Chess Robot', 'Schachroboter mit Logikchip'],
      ['tinrobot-crank', 'Crank Tin Robot', 'Blechroboter mit Kurbel'],
      ['robotspider-cablereel', 'Cable Reel Robot Spider', 'Roboterspinne mit Kabelrolle'],
      ['robotsnake-powerplug', 'Power Plug Robot Snake', 'Roboterschlange mit Stecker'],
      ['robotduck-oilcan', 'Oil Can Robot Duck', 'Roboterente mit Ölkanne'],
      ['robotbull-steelbeam', 'Steel Beam Robot Bull', 'Roboterstier mit Stahlträger'],
      ['robotrabbit-metalcarrot', 'Metal Carrot Robot Rabbit', 'Roboterhase mit Blechkarotte'],
      ['robotpenguin-coolbox', 'Cool Box Robot Penguin', 'Roboterpinguin mit Kühlbox'],
      ['robotowl-radar', 'Radar Robot Owl', 'Robotereule mit Radargerät'],
      ['robothorse-turbine', 'Turbine Robot Horse', 'Roboterpferd mit Turbine'],
      ['cyborgrat-circuitboard', 'Circuit Board Cyborg Rat', 'Cyborg-Ratte mit Platine'],
      ['cyborgcrow-magnet', 'Magnet Cyborg Crow', 'Cyborg-Krähe mit Magnet'],
      ['cyborgwolf-trackingbeacon', 'Tracking Beacon Cyborg Wolf', 'Cyborg-Wolf mit Peilsender'],
      ['cyborgbear-plasmacannon', 'Plasma Cannon Cyborg Bear', 'Cyborg-Bär mit Plasmakanone'],
      ['cyborgtoad-gasmask', 'Gas Mask Cyborg Toad', 'Cyborg-Kröte mit Gasmaske'],
      ['cyborgpig-fueltank', 'Fuel Tank Cyborg Pig', 'Cyborg-Schwein mit Tank'],
      ['cyborgsnail-rocket', 'Rocket Cyborg Snail', 'Cyborg-Schnecke mit Rakete'],
      ['spacegoat-airtank', 'Air Tank Space Goat', 'Weltraumziege mit Lufttank'],
      ['astrohamster-centrifuge', 'Centrifuge Astro Hamster', 'Astrohamster mit Zentrifuge'],
      ['astrodog-spacehelmet', 'Space Helmet Astro Dog', 'Astrohund mit Raumhelm'],
      ['astromouse-mooncheese', 'Moon Cheese Astro Mouse', 'Astromaus mit Mondkäse'],
      ['astrofrog-moonflag', 'Moon Flag Astro Frog', 'Astrofrosch mit Mondflagge'],
      ['octopusalien-raygun', 'Ray Gun Octopus Alien', 'Krakenalien mit Strahler'],
      ['crabalien-forcefield', 'Force Field Crab Alien', 'Krabbenalien mit Kraftfeld'],
      ['cyclopsalien-telescope', 'Telescope One-Eyed Alien', 'Einaugenalien mit Teleskop'],
      ['wormalien-wormhole', 'Wormhole Worm Alien', 'Wurmalien mit Wurmloch'],
      ['gasalien-gascartridge', 'Gas Cartridge Gas Alien', 'Gasalien mit Gaskartusche'],
      ['crystalalien-prism', 'Prism Crystal Alien', 'Kristallalien mit Prisma'],
      ['plantalien-fertilizer', 'Fertilizer Plant Alien', 'Pflanzenalien mit Dünger'],
      ['fungusalien-petridish', 'Petri Dish Fungus Alien', 'Pilzalien mit Petrischale'],
      ['lizardalien-computer', 'Computer Lizard Alien', 'Echsenalien mit Computer'],
      ['mothalien-lightbulb', 'Light Bulb Moth Alien', 'Mottenalien mit Glühbirne'],
      ['snailalien-voicebox', 'Voice Box Snail Alien', 'Schneckenalien mit Sprachbox'],
      ['birdalien-blackbox', 'Black Box Bird Alien', 'Vogelalien mit Blackbox'],
      ['fishalien-glasshelmet', 'Glass Helmet Fish Alien', 'Fischalien mit Glashelm'],
      ['frogalien-moonboots', 'Moon Boots Frog Alien', 'Froschalien mit Mondstiefeln'],
      ['twoheadedalien-headphones', 'Headphone Two-Headed Alien', 'Zweikopfalien mit Kopfhörern'],
      ['furalien-laserrazor', 'Laser Razor Fur Alien', 'Fellalien mit Laserrasierer'],
      ['starwhale-moonrock', 'Moon Rock Star Whale', 'Sternenwal mit Mondgestein'],
      ['nebulajelly-plasmalamp', 'Plasma Lamp Nebula Jellyfish', 'Nebelqualle mit Plasmalampe'],
      ['android-memorychip', 'Memory Chip Android', 'Android mit Speicherchip'],
      ['nanobot-microscope', 'Microscope Nanobot', 'Nanobot mit Mikroskop'],
      ['satellite-solarpanel', 'Solar Panel Satellite', 'Satellit mit Solarpanel'],
      ['moonrover-rocksample', 'Rock Sample Moon Rover', 'Mondrover mit Gesteinsprobe'],
      ['spaceprobe-goldenrecord', 'Golden Record Space Probe', 'Raumsonde mit Goldplatte'],
      ['deliverydrone-dropcrate', 'Drop Crate Delivery Drone', 'Lieferdrohne mit Abwurfkiste'],
      ['swarmdrone-signallight', 'Signal Light Swarm Drone', 'Schwarmdrohne mit Warnlicht'],
      ['computerbug-floppydisk', 'Floppy Disk Computer Bug', 'Computerkäfer mit Diskette'],
      ['virus-syringe', 'Syringe Virus', 'Virus mit Spritze'],
      ['bacterium-spraybottle', 'Spray Bottle Bacterium', 'Bakterie mit Sprühflasche'],
      ['labrat-switchpanel', 'Switch Panel Lab Rat', 'Laborratte mit Schalttafel'],
      ['cockroach-geigercounter', 'Geiger Counter Cockroach', 'Kakerlake mit Geigerzähler'],
      ['cactusmutant-hazmatsuit', 'Hazmat Suit Cactus Mutant', 'Kaktusmutant mit Schutzanzug'],
      ['neonworm-fibreoptic', 'Fibre Optic Neon Worm', 'Neonwurm mit Glasfaser'],
      ['cyberdino-remotecontrol', 'Remote Control Cyber Dino', 'Cyberdino mit Fernbedienung'],
      ['cyberbat-sonar', 'Sonar Cyber Bat', 'Cyberfledermaus mit Sonar'],
      ['cyberbee-nanohoney', 'Nano Honey Cyber Bee', 'Cyberbiene mit Nanohonig'],
      ['cyberfox-keyboard', 'Keyboard Cyber Fox', 'Cyberfuchs mit Tastatur'],
      ['cyberpanda-hoverboard', 'Hoverboard Cyber Panda', 'Cyberpanda mit Schwebebrett'],
      ['cyberkoala-sleeppod', 'Sleep Pod Cyber Koala', 'Cyberkoala mit Schlafkapsel'],
      ['cyberflamingo-neonsign', 'Neon Sign Cyber Flamingo', 'Cyberflamingo mit Neonschild'],
      ['cybergecko-vrgoggles', 'VR Goggles Cyber Gecko', 'Cybergecko mit VR-Brille'],
      ['camerarobot-tripod', 'Tripod Camera Robot', 'Kameraroboter mit Stativ'],
      ['radiorobot-handheldradio', 'Handheld Radio Radio Robot', 'Funkroboter mit Funkgerät'],
      ['trafficrobot-stopsign', 'Stop Sign Traffic Robot', 'Ampelroboter mit Stoppschild'],
      ['energybeing-coil', 'Coil Energy Being', 'Energiewesen mit Spule'],
      ['moonrabbit-spacesuit', 'Space Suit Moon Rabbit', 'Mondhase mit Raumanzug'],
      ['mooncalf-milkdispenser', 'Milk Dispenser Mooncalf', 'Mondkalb mit Milchspender'],
      ['cablemonster-powersocket', 'Power Socket Cable Monster', 'Kabelmonster mit Steckdose'],
      ['starbear-atommodel', 'Atom Model Star Bear', 'Sternenbär mit Atommodell'],
      ['cranerobot-steelhook', 'Steel Hook Crane Robot', 'Kranroboter mit Stahlhaken'],
      ['clonechick-incubator', 'Incubator Clone Chick', 'Klonküken mit Brutkasten'],
      ['robotcrab-cogwheel', 'Cogwheel Robot Crab', 'Roboterkrabbe mit Zahnrad'],
      ['hologhost-projector', 'Projector Holo Ghost', 'Hologeist mit Projektor'],
      ['cargorobot-container', 'Container Cargo Robot', 'Frachtroboter mit Container'],
    ],
    underwater: [
      ['sponge-woodenspoon', 'Wooden Spoon Sponge', 'Schwamm mit Kochlöffel'],
      ['shark-cello', 'Cello Shark', 'Hai mit Cello'],
      ['mermaid-fork', 'Fork Mermaid', 'Meerjungfrau mit Gabel'],
      ['bluewhale-petuniapot', 'Petunia Pot Blue Whale', 'Blauwal mit Petunientopf'],
      ['octopus-football', 'Football Octopus', 'Krake mit Fußball'],
      ['seaturtle-pizza', 'Pizza Sea Turtle', 'Meeresschildkröte mit Pizza'],
      ['anglerfish-shipswheel', "Ship's Wheel Anglerfish", 'Anglerfisch mit Steuerrad'],
      ['seahorse-trident', 'Trident Seahorse', 'Seepferdchen mit Dreizack'],
      ['pufferfish-seamine', 'Sea Mine Pufferfish', 'Kugelfisch mit Seemine'],
      ['hermitcrab-treasurechest', 'Treasure Chest Hermit Crab', 'Einsiedlerkrebs mit Truhe'],
      ['moray-spyglass', 'Spyglass Moray', 'Muräne mit Fernrohr'],
      ['kraken-bottleship', 'Bottle Ship Kraken', 'Riesenkrake mit Buddelschiff'],
      ['jellyfish-coralstaff', 'Coral Staff Jellyfish', 'Qualle mit Korallenstab'],
      ['lobster-cutlass', 'Cutlass Lobster', 'Hummer mit Entermesser'],
      ['narwhal-anchor', 'Anchor Narwhal', 'Narwal mit Anker'],
      ['crab-castanets', 'Castanet Crab', 'Krabbe mit Kastagnetten'],
      ['shrimp-lifering', 'Life Ring Shrimp', 'Garnele mit Rettungsring'],
      ['squid-messagebottle', 'Message Bottle Squid', 'Tintenfisch mit Flaschenpost'],
      ['cuttlefish-porthole', 'Porthole Cuttlefish', 'Sepia mit Bullauge'],
      ['nautilus-sextant', 'Sextant Nautilus', 'Nautilus mit Sextanten'],
      ['starfish-compass', 'Compass Starfish', 'Seestern mit Kompass'],
      ['seaurchin-cork', 'Cork Sea Urchin', 'Seeigel mit Korken'],
      ['clownfish-conchhorn', 'Conch Horn Clownfish', 'Clownfisch mit Muschelhorn'],
      ['surgeonfish-doctorsbag', "Doctor's Bag Surgeonfish", 'Doktorfisch mit Arztkoffer'],
      ['swordfish-fencingmask', 'Fencing Mask Swordfish', 'Schwertfisch mit Fechtmaske'],
      ['sawfish-plank', 'Plank Sawfish', 'Sägefisch mit Schiffsplanke'],
      ['hammerhead-shipsnail', "Ship's Nail Hammerhead", 'Hammerhai mit Schiffsnagel'],
      ['flyingfish-sail', 'Sail Flying Fish', 'Flugfisch mit Segel'],
      ['sunfish-shipslantern', "Ship's Lantern Sunfish", 'Mondfisch mit Schiffslaterne'],
      ['stingray-harpoon', 'Harpoon Stingray', 'Stachelrochen mit Harpune'],
      ['manta-treasuremap', 'Treasure Map Manta Ray', 'Mantarochen mit Schatzkarte'],
      ['electriceel-lightningrod', 'Lightning Rod Electric Eel', 'Zitteraal mit Blitzableiter'],
      ['catfish-fishhook', 'Fish Hook Catfish', 'Wels mit Angelhaken'],
      ['salmon-paddle', 'Paddle Salmon', 'Lachs mit Paddel'],
      ['tuna-tincan', 'Tin Can Tuna', 'Thunfisch mit Konservendose'],
      ['herring-saltbarrel', 'Salt Barrel Herring', 'Hering mit Salzfass'],
      ['sardine-tinopener', 'Tin Opener Sardine', 'Sardine mit Dosenöffner'],
      ['cod-fishingnet', 'Fishing Net Cod', 'Kabeljau mit Fischernetz'],
      ['flounder-signalflag', 'Signal Flag Flounder', 'Flunder mit Signalflagge'],
      ['grouper-rudder', 'Rudder Grouper', 'Zackenbarsch mit Ruderblatt'],
      ['piranha-napkin', 'Napkin Piranha', 'Piranha mit Serviette'],
      ['barracuda-boardingaxe', 'Boarding Axe Barracuda', 'Barrakuda mit Enterbeil'],
      ['lionfish-shipscannon', "Ship's Cannon Lionfish", 'Rotfeuerfisch mit Kanone'],
      ['stonefish-cannonball', 'Cannonball Stonefish', 'Steinfisch mit Kanonenkugel'],
      ['leafyseadragon-seaweedcape', 'Seaweed Cape Leafy Seadragon', 'Fetzenfisch mit Algenumhang'],
      ['oarfish-oar', 'Oar Oarfish', 'Riemenfisch mit Ruder'],
      ['coelacanth-fossil', 'Fossil Coelacanth', 'Quastenflosser mit Fossil'],
      ['gulpereel-bilgepump', 'Bilge Pump Gulper Eel', 'Pelikanaal mit Lenzpumpe'],
      ['lanternfish-oillamp', 'Oil Lamp Lanternfish', 'Laternenfisch mit Öllampe'],
      ['vampiresquid-pearlnecklace', 'Pearl Necklace Vampire Squid', 'Vampirkalmar mit Perlenkette'],
      ['ghostshark-shipsbell', "Ship's Bell Ghost Shark", 'Geisterhai mit Schiffsglocke'],
      ['isopod-hammock', 'Hammock Giant Isopod', 'Riesenassel mit Hängematte'],
      ['barnacle-hullplate', 'Hull Plate Barnacle', 'Seepocke mit Bordwand'],
      ['giantclam-pearl', 'Pearl Giant Clam', 'Riesenmuschel mit Perle'],
      ['oyster-powderbox', 'Powder Box Oyster', 'Auster mit Puderdose'],
      ['scallop-seafan', 'Sea Fan Scallop', 'Jakobsmuschel mit Seefächer'],
      ['seasnail-eartrumpet', 'Ear Trumpet Sea Snail', 'Meeresschnecke mit Hörrohr'],
      ['seaslug-bathrobe', 'Bathrobe Sea Slug', 'Nacktschnecke mit Bademantel'],
      ['seacucumber-saltshaker', 'Salt Shaker Sea Cucumber', 'Seegurke mit Salzstreuer'],
      ['seaanemone-shellcomb', 'Shell Comb Sea Anemone', 'Seeanemone mit Muschelkamm'],
      ['coralpolyp-amphora', 'Amphora Coral Polyp', 'Korallenpolyp mit Amphore'],
      ['kelpspirit-seaweedflute', 'Seaweed Flute Kelp Spirit', 'Tanggeist mit Algenflöte'],
      ['dolphin-surfboard', 'Surfboard Dolphin', 'Delfin mit Surfbrett'],
      ['orca-pirateflag', 'Pirate Flag Orca', 'Orca mit Piratenflagge'],
      ['beluga-tuningfork', 'Tuning Fork Beluga', 'Beluga mit Stimmgabel'],
      ['humpback-gramophone', 'Gramophone Humpback Whale', 'Buckelwal mit Grammofon'],
      ['spermwhale-logbook', 'Logbook Sperm Whale', 'Pottwal mit Logbuch'],
      ['seal-beachball', 'Beach Ball Seal', 'Robbe mit Wasserball'],
      ['sealion-foghorn', 'Foghorn Sea Lion', 'Seelöwe mit Nebelhorn'],
      ['walrus-captainshat', "Captain's Hat Walrus", 'Walross mit Kapitänsmütze'],
      ['elephantseal-divinghelmet', 'Diving Helmet Elephant Seal', 'See-Elefant mit Tauchhelm'],
      ['seaotter-pebble', 'Pebble Sea Otter', 'Seeotter mit Kieselstein'],
      ['manatee-snorkel', 'Snorkel Manatee', 'Seekuh mit Schnorchel'],
      ['penguin-icepick', 'Ice Pick Penguin', 'Pinguin mit Eispickel'],
      ['puffin-fishingrod', 'Fishing Rod Puffin', 'Papageitaucher mit Angelrute'],
      ['seagull-fishsandwich', 'Fish Sandwich Seagull', 'Möwe mit Fischbrötchen'],
      ['albatross-crowsnest', "Crow's Nest Albatross", 'Albatros mit Krähennest'],
      ['cormorant-shipsbiscuit', "Ship's Biscuit Cormorant", 'Kormoran mit Zwieback'],
      ['seasnake-bosunswhistle', "Bosun's Whistle Sea Snake", 'Seeschlange mit Bootspfeife'],
      ['marineiguana-lavastone', 'Lava Stone Marine Iguana', 'Meerechse mit Lavastein'],
      ['axolotl-magicshell', 'Magic Shell Axolotl', 'Axolotl mit Zaubermuschel'],
      ['merman-spiritlevel', 'Spirit Level Merman', 'Wassermann mit Wasserwaage'],
      ['selkie-raincoat', 'Raincoat Selkie', 'Selkie mit Regenmantel'],
      ['siren-shellharp', 'Shell Harp Siren', 'Sirene mit Muschelharfe'],
      ['hippocamp-chariotwheel', 'Chariot Wheel Hippocamp', 'Hippokamp mit Wagenrad'],
      ['leviathan-shipsmast', "Ship's Mast Leviathan", 'Leviathan mit Schiffsmast'],
      ['seadragon-figurehead', 'Figurehead Sea Dragon', 'Seedrache mit Galionsfigur'],
      ['ghostpirate-hookhand', 'Hook Hand Ghost Pirate', 'Geisterpirat mit Hakenhand'],
      ['waterspirit-airbubble', 'Air Bubble Water Spirit', 'Wassergeist mit Luftblase'],
      ['blobfish-velvetcushion', 'Velvet Cushion Blobfish', 'Blobfisch mit Samtkissen'],
      ['frogfish-speakingtube', 'Speaking Tube Frogfish', 'Krötenfisch mit Sprachrohr'],
      ['parrotfish-pegleg', 'Peg Leg Parrotfish', 'Papageifisch mit Holzbein'],
      ['boxfish-seabag', 'Sea Bag Boxfish', 'Kofferfisch mit Seesack'],
      ['trumpetfish-tuba', 'Tuba Trumpetfish', 'Trompetenfisch mit Tuba'],
      ['mudskipper-stilts', 'Stilt Mudskipper', 'Schlammspringer mit Stelzen'],
      ['horseshoecrab-ironhelmet', 'Iron Helmet Horseshoe Crab', 'Pfeilschwanzkrebs mit Helm'],
      ['boxercrab-boxinggloves', 'Boxing Glove Boxer Crab', 'Boxkrebs mit Boxhandschuhen'],
      ['krill-dipnet', 'Dip Net Krill', 'Krill mit Kescher'],
      ['seaspider-rigging', 'Rigging Sea Spider', 'Seespinne mit Takelage'],
      ['platypus-submarine', 'Submarine Platypus', 'Schnabeltier mit U-Boot'],
    ],
  };
  const FILES = { woodcut: '/avatars/woodcut.js', fantasy: '/avatars/fantasy.js', collective: '/avatars/collective.js', underwater: '/avatars/underwater.js' };
  const LIST = Object.entries(NAMES).flatMap(([set, list]) => list.map(([id, en, de]) => ({ id, set, en, de })));
  const BY_ID = new Map(LIST.map((a) => [a.id, a]));
  const DRAWN = {}; // the loaded sets: { set: { id: [creature, thing] } }

  // A dark jewel tone per avatar, like the app's own background, picked from its id.
  const TONES = ['#3b1822', '#0f3036', '#171c38', '#18301f', '#2d1838', '#33200f', '#1d2734', '#3a2c10', '#26122a', '#10292a'];
  const hashOf = (id) => { let h = 7; for (const ch of id) h = (h * 131 + ch.charCodeAt(0)) >>> 0; return h; };
  const bgOf = (id) => TONES[hashOf(id) % TONES.length];
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const GOLD = '#e7c06a';
  const INK = '#1f1915';

  // ---------- eyes and moods
  const num = (v) => Number(v);
  const bbox = (d) => {
    const n = (d.match(/-?\d*\.?\d+/g) || []).map(Number);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i + 1 < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); }
    return [x0, y0, x1, y1];
  };
  const contains = ([tag, at], x, y) => {
    if (tag === 'circle') return (x - at.cx) ** 2 + (y - at.cy) ** 2 <= at.r ** 2;
    if (tag === 'ellipse') return ((x - at.cx) / at.rx) ** 2 + ((y - at.cy) / at.ry) ** 2 <= 1;
    if (tag === 'path' && !/[a-z]/.test(at.d.replace(/[zZ]/g, ''))) { const [x0, y0, x1, y1] = bbox(at.d); return x >= x0 && x <= x1 && y >= y0 && y <= y1; }
    return false;
  };
  const SKIN = (r) => !['line', 'eye', 'nose', 'glow', 'blush', 'smile', 'white', 'hole'].includes(r) && !String(r).startsWith('thick');
  // The eyes of an animal: each with its size and the colour of the face around it (for the lids).
  function eyesOf(a) {
    const out = [];
    const seen = new Set();
    a.shapes.forEach((s, i) => {
      const [tag, at, role] = s;
      if (role !== 'eye' || (tag !== 'circle' && tag !== 'ellipse')) return;
      const cx = num(at.cx), cy = num(at.cy);
      const rx = num(at.r || at.rx), ry = num(at.r || at.ry);
      if (rx < 1.4) return;
      const before = a.shapes.slice(0, i).reverse();
      const white = before.find((b) => b[2] === 'white' && (b[0] === 'circle' || b[0] === 'ellipse') && contains(b, cx, cy));
      let e = { cx, cy, rx, ry };
      let from = before;
      if (white) {
        if (seen.has(white)) return;
        seen.add(white);
        const w = white[1];
        e = { cx: num(w.cx), cy: num(w.cy), rx: num(w.r || w.rx), ry: num(w.r || w.ry) };
        from = a.shapes.slice(0, a.shapes.indexOf(white)).reverse();
      }
      let face = from.find((b) => SKIN(b[2]) && contains(b, e.cx, e.cy));
      // A small round patch right round the eye is the eyeball (chameleon, frog, owl): the lid covers it.
      if (!white && face && face[2] !== 'main' && (face[0] === 'circle' || face[0] === 'ellipse')) {
        const f = face[1];
        const R = num(f.r || f.rx), Ry = num(f.r || f.ry);
        if (R <= 10.5 && R >= rx * 1.4 && !seen.has(face)) {
          seen.add(face);
          e = { cx: num(f.cx), cy: num(f.cy), rx: R, ry: Ry };
          const rest = a.shapes.slice(0, a.shapes.indexOf(face)).reverse();
          face = rest.find((b) => SKIN(b[2]) && contains(b, e.cx, e.cy));
        } else if (seen.has(face)) return;
      }
      e.face = a.lid || (face ? face[2] : 'main');
      out.push(e);
    });
    return out;
  }
  // f: how far the lid comes down (0 open … 1 shut); m: its slant (positive = lower towards the nose).
  const MOODS = { sly: { f: 0.5, m: 0 }, smug: { f: 0.46, m: -0.32 }, grumpy: { f: 0.42, m: 0.5, brow: 1 }, wary: { f: 0.18, m: 0, brow: 2 }, sleepy: { f: 0.88, m: 0, lash: 1 },
    hurt: { f: 0.34, m: -0.42, brow: 2 } };
  const MOOD_ROLL = ['sly', 'smug', 'grumpy', 'wary'];
  const f2 = (v) => +v.toFixed(2);
  function lids(eyes, mood) {
    const M = MOODS[mood] || MOODS.sly;
    const out = [];
    for (const e of eyes) {
      const m = e.cx < 42 ? M.m : -M.m;
      const line = (x) => e.cy - e.ry + M.f * 2 * e.ry + m * (x - e.cx);
      const N = 44;
      const pts = [];
      for (let i = 0; i < N; i++) { const t = (2 * Math.PI * i) / N; pts.push([e.cx + e.rx * Math.cos(t), e.cy + e.ry * Math.sin(t)]); }
      const poly = [];
      const edge = [];
      for (let i = 0; i < N; i++) {
        const p = pts[i], q = pts[(i + 1) % N];
        const gp = p[1] - line(p[0]), gq = q[1] - line(q[0]);
        if (gp < 0) poly.push(p);
        if ((gp < 0) !== (gq < 0)) {
          const k = gp / (gp - gq);
          const c = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
          poly.push(c);
          edge.push(c);
        }
      }
      if (poly.length < 3) continue;
      out.push(['path', { d: 'M' + poly.map(([x, y]) => `${f2(x)} ${f2(y)}`).join(' L') + ' Z' }, `lid:${e.face}`]);
      if (edge.length === 2) {
        const [p, q] = edge;
        out.push(['path', { d: `M${f2(p[0])} ${f2(p[1])} L${f2(q[0])} ${f2(q[1])}` }, 'brow']);
        if (M.lash) {
          const lx = (p[0] + q[0]) / 2, ly = (p[1] + q[1]) / 2;
          out.push(['path', { d: `M${f2(lx - e.rx * 0.5)} ${f2(ly + 0.4)} l-.6 1.4 M${f2(lx)} ${f2(ly + 0.6)} l0 1.5 M${f2(lx + e.rx * 0.5)} ${f2(ly + 0.4)} l.6 1.4` }, 'line']);
        }
      }
      const r = Math.max(e.rx, 2.6);
      const inner = e.cx < 42 ? 1 : -1;
      if (M.brow === 1) out.push(['path', { d: `M${f2(e.cx - inner * r * 1.3)} ${f2(e.cy - e.ry - r * 1.05)} L${f2(e.cx + inner * r * 1.15)} ${f2(e.cy - e.ry - r * 0.25)}` }, 'brow']);
      if (M.brow === 2 && e.cx > 42) out.push(['path', { d: `M${f2(e.cx - r * 1.2)} ${f2(e.cy - e.ry - r * 0.7)} Q${f2(e.cx)} ${f2(e.cy - e.ry - r * 1.7)} ${f2(e.cx + r * 1.2)} ${f2(e.cy - e.ry - r * 0.8)}` }, 'brow']);
    }
    return out;
  }
  // The mouth line, reshaped by the mood.
  function mouthOf(d, mood) {
    const m = d.match(/M(-?[\d.]+) (-?[\d.]+) Q(-?[\d.]+) (-?[\d.]+) (-?[\d.]+)/);
    if (!m) return d;
    const x0 = +m[1], y = +m[2], cx = +m[3], x1 = +m[5];
    const w = (x1 - x0) / 2;
    switch (mood) {
      case 'grumpy': return `M${x0} ${y + 1.6} Q${cx} ${y - 1.2} ${x1} ${y + 1.6}`;
      case 'sleepy': return `M${f2(cx - w * 0.5)} ${y + 1} Q${cx} ${y + 1.8} ${f2(cx + w * 0.5)} ${y + 1}`;
      case 'wary': case 'hurt': return `M${x0} ${y + 1} q${f2(w / 2)} -1.6 ${f2(w)} 0 q${f2(w / 2)} 1.6 ${f2(w)} 0`;
      default: return `M${x0} ${y + 0.6} Q${cx} ${y + 1.8} ${x1} ${y - 1.8} M${x1 - 0.4} ${y - 2.8} l1.2 1.6`;
    }
  }

  // The layers of one avatar: under (behind the creature), the creature, its lids and brows, over (in front) and the paws
  // on top. Each entry is [shape, palette]. null = unknown, or its set is not loaded.
  //   creature: pal, shapes; head [cx, cy, rx, ry], top (where a bandage or hat sits), mouth [x, y]; paw (PAWS), pawRole;
  //     at [dx, dy, scale]; lid (the role of the eyelids); for the styles coat, inks (the woodcut's own colours), robot
  //   thing: pal, under, over (shapes), paws [[x, y]], mood; side (where the collective's machine sits)
  function compose(id) {
    const known = BY_ID.get(id);
    const drawn = known && DRAWN[known.set] && DRAWN[known.set][id];
    if (!drawn) return null;
    const [aid, tid] = id.split('-');
    const a = { ...place(drawn[0]), id: aid }, t = { ...drawn[1], id: tid };
    const head = a.head || [42, 48, 22, 20];
    const eyes = eyesOf(a);
    const anchors = { head, top: a.top || [42, 28], neck: a.neck || 69, mouth: a.mouth || [42, 61], eyes };
    const mood = t.mood || MOOD_ROLL[hashOf(aid) % MOOD_ROLL.length];
    const own = (s) => [s, a.pal], thing = (s) => [s, t.pal];
    return { id, set: known.set, a, t, head, anchors, mood, bg: bgOf(id), under: (t.under || []).map(thing), animal: a.shapes.map(own), face: lids(eyes, mood).map(own),
      over: (t.over || []).map(thing), paws: (t.paws || []).flatMap(([x, y]) => PAWS[a.paw || 'paw'](x, y, a.pawRole || 'main')).map(own) };
  }

  // ---------- hurt
  // Below 30 % life an avatar looks battered: a bandage round the head or a bump with a plaster, a
  // black eye or a plaster on the cheek, dizzy stars or a sweat drop, and a worried face. Which of
  // them, the avatar's id decides. Drawn from the head and eye positions, so it fits every animal.
  const HURT = { main: '#f3ecdc', light: '#e9b48a', dark: '#b89a7a', accent: '#9ad0f0', x1: '#b3172b' };
  // A trickle of blood running down from x/y, ending in a drop.
  const trickle = (x, y, n = 10) => [P(`M${f2(x - 1.7)} ${f2(y)} Q${f2(x - 2.1)} ${f2(y + n * 0.6)} ${f2(x - 0.4)} ${f2(y + n)} Q${f2(x + 1.9)} ${f2(y + n * 0.5)} ${f2(x + 1.7)} ${f2(y)} Z`, 'x1'),
    P(`M${f2(x - 0.4)} ${f2(y + n - 1)} Q${f2(x - 2.4)} ${f2(y + n + 2.6)} ${f2(x - 0.4)} ${f2(y + n + 3.4)} Q${f2(x + 1.6)} ${f2(y + n + 2.6)} ${f2(x - 0.4)} ${f2(y + n - 1)} Z`, 'x1')];
  const plaster = (x, y, deg, k = 1.3) => G(`translate(${f2(x)} ${f2(y)}) rotate(${deg}) scale(${k})`, [P('M-5.5 -1.7 L5.5 -1.7 L5.5 1.7 L-5.5 1.7 Z', 'light'),
    P('M-1.7 -5.5 L1.7 -5.5 L1.7 5.5 L-1.7 5.5 Z', 'light'), C(-0.6, -0.6, 0.35, 'dark'), C(0.6, 0.6, 0.35, 'dark')]);
  function hurt(c) {
    const [hx, hy, rx, ry] = c.head;
    const eyes = c.anchors.eyes;
    const h = hashOf(c.id);
    const eyeTop = eyes.length ? Math.min(...eyes.map((e) => e.cy - e.ry)) : hy - ry * 0.3;
    const head = [], top = [], clip = [];
    const crown = Math.min(hy - ry, eyeTop - 3); // the top of the head, above the eyes also for eyes on stalks
    const nearEye = (x, y, d) => eyes.some((e) => Math.hypot((x - e.cx) / (e.rx + d), (y - e.cy) / (e.ry + d)) < 1);
    // A bandage round the head above the eyes, cut to the head, with its knot at the side; where the eyes
    // sit too high for it, a bump with a plaster instead.
    const y2 = eyeTop - 2;
    const y1 = Math.max(hy - ry + 1, eyeTop - 10);
    if (y2 - y1 >= 4.5 && !(h % 3 === 0)) {
      const x0 = hx - rx - 3, x1 = hx + rx + 3;
      clip.push(['g', { 'clip-path': `url(#vlh-${c.id})` }, [P(`M${f2(x0)} ${f2(y1 + 1.5)} L${f2(x1)} ${f2(y1 - 1.5)} L${f2(x1)} ${f2(y2 - 1.5)} L${f2(x0)} ${f2(y2 + 1.5)} Z`),
        L(`M${f2(hx - rx * 0.4)} ${f2(y1 + 1.2)} l1.6 ${f2(y2 - y1 - 1)} M${f2(hx + rx * 0.2)} ${f2(y1 + 0.4)} l1.6 ${f2(y2 - y1 - 1)}`),
        E(f2(hx - rx * 0.62), f2((y1 + y2) / 2), 3.4, f2((y2 - y1) * 0.34), 'x1'), E(f2(hx - rx * 0.62 + 3), f2((y1 + y2) / 2 + 0.8), 1.4, 1, 'x1')]]);
      const kx = hx + rx * 0.86, ky = (y1 + y2) / 2 - 1.4;
      head.push(P(`M${f2(kx)} ${f2(ky)} q8 -6 11 -1 q-5 1 -10 3 Z`), P(`M${f2(kx)} ${f2(ky + 1)} q9 1 9 7 q-4 -2 -9 -5 Z`), C(kx, ky + 0.4, 2.2));
    } else {
      const bx = hx - rx * 0.4, by = crown + 1;
      head.push(['ellipse', { cx: f2(bx), cy: f2(by), rx: 4.5, ry: 3.6 }, 'bump'], plaster(bx, by - 1.5, 25, 1));
    }
    // Blood: a trickle down the side of the head, clear of the eyes, and a few drops below.
    let tx = hx - rx * 0.72;
    const ty = h % 3 === 0 || y2 - y1 < 4.5 ? crown + 4 : y2;
    for (let i = 0; i < 6 && eyes.some((e) => Math.abs(tx - e.cx) < e.rx + 3 && ty + 14 > e.cy - e.ry); i++) tx -= 1.5;
    head.push(...trickle(tx, ty, 9 + (h % 4)));
    top.push(E(24, 97, 2.4, 1.2, 'x1'), E(30, 99, 1.4, 0.8, 'x1'), C(20, 94, 0.9, 'x1'));
    // A black eye, or a plaster on the cheek (moved down while it would touch an eye).
    // It sits on the outer cheek and moves outwards, never onto the mouth or the snout.
    const [mx, my] = c.anchors.mouth || [hx, hy + ry * 0.5];
    const clear = (x, y) => !nearEye(x, y, 6) && Math.hypot((x - mx) / 13, (y - my) / 9) >= 1;
    const cheek = (side) => {
      let x = hx + side * rx * 0.62, y = hy + ry * 0.12;
      for (let i = 0; i < 10 && !clear(x, y); i++) x += side * 1.2;
      return clear(x, y) && Math.abs(x - hx) <= rx + 1 ? plaster(x, y, side < 0 ? -20 : 18, 1.1) : null;
    };
    const right = eyes.filter((e) => e.cx >= hx).sort((p, q) => q.cx - p.cx)[0] || eyes[0];
    if (right && (h >> 1) % 3) top.push(E(right.cx, right.cy, f2(right.rx + 2.2), f2(right.ry + 2.2), 'bruise'));
    else top.push(cheek(1) || E(right ? right.cx : hx, right ? right.cy : hy, 5, 5, 'bruise'));
    if ((h >> 2) % 2) { const pl = cheek(-1); if (pl) top.push(pl); }
    // Dizzy stars over the head, and sometimes a sweat drop at its side.
    const sy = crown - 6;
    top.push(E(hx, sy, f2(rx * 0.85), 3.2, 'pale'), P(star(hx - rx * 0.72, sy + 1.2, 4, 1.7), 'gold'), P(star(hx + rx * 0.25, sy - 2.8, 3.4, 1.4), 'gold'),
      P(star(hx + rx * 0.82, sy + 1.6, 3, 1.3), 'gold'));
    if ((h >> 3) % 2) {
      const dx = hx + rx + 2, dy = hy - ry * 0.2;
      top.push(P(`M${f2(dx)} ${f2(dy - 5.5)} Q${f2(dx + 3.6)} ${f2(dy)} ${f2(dx)} ${f2(dy + 2.4)} Q${f2(dx - 3.6)} ${f2(dy)} ${f2(dx)} ${f2(dy - 5.5)} Z`, 'accent'));
    }
    const def = `<defs><clipPath id="vlh-${c.id}"><ellipse cx="${hx}" cy="${hy}" rx="${rx + 1}" ry="${ry + 1}"/></clipPath></defs>`;
    return { head: [...clip, ...head].map((s) => [s, s[2] === 'bump' ? c.a.pal : HURT]).map(([s, pal]) => (s[2] === 'bump' ? [[s[0], s[1], 'main'], pal] : [s, pal])),
      top: top.map((s) => [s, HURT]), face: lids(eyes, 'hurt').map((s) => [s, c.a.pal]), def };
  }

  // ---------- rendering
  const attrs = (o) => Object.entries(o).map(([k, v]) => `${k}="${v}"`).join(' ');

  // Painted style: rich colour with light and shade on every shape, wobbly ink lines and hatching,
  // a gold rim light, set in front of a dark jewel-toned night like the rest of the app.
  const SHADE = 'url(#vlp-shade)';
  const FX = { paper: '#efe4cc', tea: '#b8743a', toast: '#e0a868', carve: '#ffd36a', leaf: '#d9782e', dirt: '#5a3a22', gold: GOLD };
  const ROUND = 'stroke-linecap="round" stroke-linejoin="round"';
  function paintAvatar(shape, pal, bg, layer, mood) {
    const [tag, at, role] = shape;
    if (tag === 'g') return `<g ${attrs(at)}>${role.map((s) => paintAvatar(s, pal, bg, layer, mood)).join('')}</g>`;
    const a = role === 'smile' ? attrs({ d: mouthOf(at.d, mood) }) : attrs(at);
    if (role.startsWith('thick:')) {
      const c = pal[role.slice(6)] || FX[role.slice(6)] || pal.main;
      return layer === 'ink' ? `<${tag} ${a} fill="none" stroke="${INK}" stroke-width="4.4" ${ROUND}/>` +
        `<${tag} ${a} fill="none" stroke="${c}" stroke-width="2.4" ${ROUND}/>` : '';
    }
    if (role.startsWith('lid:')) {
      const r = role.slice(4);
      const c = r === 'dark' ? pal.dark || pal.main : pal[r] || pal.main;
      return layer === 'ink' ? `<${tag} ${a} fill="none" stroke="${INK}" stroke-width=".8" ${ROUND}/>` : `<${tag} ${a} fill="${c}"/><${tag} ${a} fill="${SHADE}"/>`;
    }
    if (layer === 'ink') {
      switch (role) {
        case 'glow': case 'blush': case 'dust': case 'pale': case 'fx': case 'bruise': return '';
        case 'bubble': return `<${tag} ${a} fill="none" stroke="#e8f4ff" stroke-width=".7" opacity=".85"/>`;
        case 'eye': case 'nose': {
          let s = `<${tag} ${a} fill="${INK}"/>`;
          const r = Number(at.r || at.rx);
          if (role === 'eye' && r >= 2.2) s += `<circle cx="${(Number(at.cx) + r * 0.35).toFixed(2)}" cy="${(Number(at.cy) - r * 0.38).toFixed(2)}" r="${(r * 0.3).toFixed(2)}" fill="#fff4d8"/>`;
          return s;
        }
        case 'line': case 'smile': return `<${tag} ${a} fill="none" stroke="${INK}" stroke-width="1.5" ${ROUND}/>`;
        case 'brow': return `<${tag} ${a} fill="none" stroke="${INK}" stroke-width="1.7" ${ROUND}/>`;
        case 'lens': return `<${tag} ${a} fill="none" stroke="${INK}" stroke-width="1.3"/><circle cx="${Number(at.cx) - 2}" cy="${Number(at.cy) - 2.4}" r="1.4" fill="#fff"/>`;
        default: return `<${tag} ${a} fill="none" stroke="${INK}" stroke-width="${role === 'white' ? 1 : 1.4}" ${ROUND}/>`;
      }
    }
    switch (role) {
      case 'line': case 'eye': case 'nose': case 'smile': case 'brow': case 'blush': case 'bubble': return '';
      case 'fx': return `<${tag} ${a} fill="none" stroke="${GOLD}" stroke-width="1.2" ${ROUND} opacity=".9"/>`;
      case 'bruise': return `<${tag} ${a} fill="#6a3a8a" opacity=".3"/><${tag} ${a} fill="none" stroke="#5a2a7a" stroke-width="3" opacity=".8"/>`;
      case 'pale': return `<${tag} ${a} fill="none" stroke="#d8e6ee" stroke-width="1" ${ROUND} opacity=".7"/>`;
      case 'dust': return `<${tag} ${a} fill="#d9cbb0" opacity=".3"/>`;
      case 'lens': return `<${tag} ${a} fill="#d6f0fa" opacity=".28"/>`;
      case 'glow': return `<${tag} ${a} fill="${pal.light}" opacity=".5" filter="url(#vlp-bloom)"/>`;
      case 'hole': return `<${tag} ${a} fill="${bg}"/>`;
      case 'white': return `<${tag} ${a} fill="#f6eedc"/><${tag} ${a} fill="${SHADE}"/>`;
      case 'dark': {
        const c = pal.dark || pal.main;
        return `<${tag} ${a} fill="${c}"/><${tag} ${a} fill="${SHADE}"/><${tag} ${a} fill="url(#vlp-hatch)" opacity=".5"/><${tag} ${a} fill="url(#vlp-cross)" mask="url(#vlp-side)" opacity=".65"/>`;
      }
      default: {
        const c = FX[role] || pal[role] || pal.main;
        return `<${tag} ${a} fill="${c}"/><${tag} ${a} fill="${SHADE}"/><${tag} ${a} fill="url(#vlp-hatch)" mask="url(#vlp-side)" opacity=".9"/>`;
      }
    }
  }
  // The outline of the whole figure in one colour, for the rim light and the cast shadow.
  const NOSIL = new Set(['line', 'eye', 'nose', 'glow', 'blush', 'smile', 'fx', 'pale', 'bubble', 'dust', 'brow', 'lens', 'bruise']);
  function silhouette(shape, col) {
    const [tag, at, role] = shape;
    if (tag === 'g') return `<g ${attrs(at)}>${role.map((s) => silhouette(s, col)).join('')}</g>`;
    if (NOSIL.has(role) || role.startsWith('lid:')) return '';
    if (role.startsWith('thick:')) return `<${tag} ${attrs(at)} fill="none" stroke="${col}" stroke-width="4.4" ${ROUND}/>`;
    return `<${tag} ${attrs(at)}/>`;
  }

  // The night behind: a candle glow behind the head, a faint gold ring, a few gold sparks, the
  // figure's shadow on the ground and darker corners.
  const SPOTS = [[8, 10], [20, 6], [90, 10], [94, 30], [6, 34], [86, 50], [12, 56], [70, 6], [32, 8], [4, 72], [94, 70]];
  const SPARK = (x, y, k) => `<path d="M${x} ${y - 3 * k} Q${x + 0.4 * k} ${y - 0.4 * k} ${x + 3 * k} ${y} Q${x + 0.4 * k} ${y + 0.4 * k} ${x} ${y + 3 * k} Q${x - 0.4 * k} ${y + 0.4 * k} ${x - 3 * k} ${y} Q${x - 0.4 * k} ${y - 0.4 * k} ${x} ${y - 3 * k} Z" fill="${GOLD}"/>`;
  function background(id, bg) {
    let h = hashOf(id);
    const next = () => (h = (h * 1103515245 + 12345) >>> 0) / 4294967296;
    let s = `<rect width="100" height="100" fill="${bg}"/><rect width="100" height="100" fill="url(#vlp-vig)"/>`;
    s += `<circle cx="44" cy="42" r="46" fill="url(#vlp-glow)"/>`;
    s += `<circle cx="44" cy="46" r="43" fill="none" stroke="${GOLD}" stroke-width=".5" stroke-dasharray="1 2.2" opacity=".35"/>`;
    s += `<circle cx="44" cy="46" r="39.5" fill="none" stroke="${GOLD}" stroke-width=".35" opacity=".22"/>`;
    const n = 4 + Math.floor(next() * 3);
    const spots = SPOTS.slice().sort(() => next() - 0.5).slice(0, n);
    for (const [x, y] of spots) {
      const k = 0.5 + next() * 0.6;
      s += next() < 0.7 ? `<g opacity="${(0.45 + next() * 0.45).toFixed(2)}">${SPARK(x, y, k)}</g>` : `<circle cx="${x}" cy="${y}" r=".7" fill="${GOLD}" opacity=".55"/>`;
    }
    s += `<ellipse cx="44" cy="99" rx="40" ry="7" fill="#000" opacity=".45" filter="url(#vlp-bloom)"/>`;
    return s;
  }

  const PAINT_DEFS = '<defs>' +
    '<linearGradient id="vlp-shade" x1="0" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#fff3d6" stop-opacity=".34"/><stop offset=".42" stop-color="#fff3d6" stop-opacity="0"/>' +
    '<stop offset=".62" stop-color="#1a0c06" stop-opacity="0"/><stop offset="1" stop-color="#1a0c06" stop-opacity=".45"/></linearGradient>' +
    '<radialGradient id="vlp-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#f6d488" stop-opacity=".5"/><stop offset=".55" stop-color="#e7a64a" stop-opacity=".16"/><stop offset="1" stop-color="#e7a64a" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="vlp-vig" cx=".46" cy=".44" r=".72"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient>' +
    '<pattern id="vlp-hatch" width="1.9" height="1.9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.9" stroke="#1f1915" stroke-width=".4"/></pattern>' +
    '<pattern id="vlp-cross" width="1.9" height="1.9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="1.9" stroke="#1f1915" stroke-width=".4"/></pattern>' +
    '<linearGradient id="vlp-sideg" x1="0" y1="0" x2="1" y2="1"><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset=".95" stop-color="#fff" stop-opacity=".95"/></linearGradient>' +
    '<mask id="vlp-side" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#vlp-sideg)"/></mask>' +
    '<mask id="vlp-bite" maskContentUnits="objectBoundingBox" x="-.2" y="-.2" width="1.4" height="1.4"><rect x="-.2" y="-.2" width="1.4" height="1.4" fill="#fff"/>' +
    '<circle cx=".02" cy=".34" r=".2" fill="#000"/><circle cx=".12" cy=".14" r=".13" fill="#000"/></mask>' +
    '<filter id="vlp-bloom" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3"/></filter>' +
    '<filter id="vlp-wash" x="-4%" y="-4%" width="108%" height="108%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="3" result="n"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" xChannelSelector="R" yChannelSelector="G" result="d"/>' +
    '<feColorMatrix in="d" type="matrix" values=".84 .1 .04 0 0  .05 .8 .06 0 0  .03 .08 .72 0 0  0 0 0 1 0" result="m"/>' +
    '<feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="1" seed="5" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 .2  0 0 0 0 .12  0 0 0 0 .05  0 0 0 -1.2 .6" result="gg"/>' +
    '<feComposite in="gg" in2="d" operator="in" result="grain"/><feMerge><feMergeNode in="m"/><feMergeNode in="grain"/></feMerge></filter>' +
    '</defs>';

  function painted(id, isHurt) {
    const c = compose(id);
    if (!c) return null;
    const h = isHurt ? hurt(c) : null;
    const all = h ? [...c.under, ...c.animal, ...h.face, ...h.head, ...c.over, ...c.paws, ...h.top] : [...c.under, ...c.animal, ...c.face, ...c.over, ...c.paws];
    // Each shape gets its colour, then its ink, so outlines behind a shape stay hidden.
    const one = ([s, pal]) => paintAvatar(s, pal, c.bg, 'fill', c.mood) + paintAvatar(s, pal, c.bg, 'ink', c.mood);
    const sil = all.map(([s]) => silhouette(s, '#000')).join('');
    const rim = all.map(([s]) => silhouette(s, GOLD)).join('');
    // A hurt figure leans a little, as if it had just been hit.
    const layered = `<g filter="url(#vlp-wash)"${h ? ' transform="rotate(-6 44 96)"' : ''}><g transform="translate(1.8 2)" fill="#000" opacity=".4">${sil}</g>` +
      `<g transform="translate(-1 -1.1)" fill="${GOLD}" opacity=".85">${rim}</g>${all.map(one).join('')}</g>`;
    return PAINT_DEFS + (h ? h.def : '') + background(id, c.bg) + layered;
  }

  const name = (id, lang = 'en') => { const a = BY_ID.get(String(id)); return a ? a[lang === 'de' ? 'de' : 'en'] : ''; };
  // Case-insensitive, with ß and ss treated alike ("STRAUSS" is "Strauß").
  const fold = (s) => String(s || '').trim().toLowerCase().replace(/ß/g, 'ss');
  const byLowerName = new Map(LIST.flatMap((a) => [[fold(a.en), a.id], [fold(a.de), a.id]]));

  const frame = (inside, more = '') => `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"${more}>${inside}</svg>`;
  const NOBODY = '<rect width="100" height="100" fill="#3a4152"/><circle cx="50" cy="40" r="16" fill="#8a93a6"/><ellipse cx="50" cy="90" rx="30" ry="22" fill="#8a93a6"/>';
  const cache = Object.create(null);
  const loading = new Set();
  // Loads the file of a set in the browser. The placeholders on the page then become the avatars.
  function load(set) {
    if (typeof document === 'undefined' || DRAWN[set] || loading.has(set)) return;
    loading.add(set);
    const file = document.createElement('script');
    file.src = FILES[set];
    file.onload = file.onerror = () => { loading.delete(set); file.remove(); }; // after an error the next picture tries again
    document.head.append(file);
  }
  const AV = {
    list: LIST, // { id, set, en, de }
    ids: LIST.map((a) => a.id),
    sets: Object.fromEntries(Object.entries(NAMES).map(([set, list]) => [set, list.map(([id]) => id)])),
    // The player name for an avatar id: "Pizza Sea Turtle" / "Meeresschildkröte mit Pizza".
    name,
    // The avatar id whose name this is (in either language), or null.
    byName: (n) => byLowerName.get(fold(n)) || null,
    // Complete SVG for an avatar id, in the style of its set. hurt: the battered picture for low life. Unknown ids get a
    // neutral placeholder, and so do those whose set is still on its way.
    svg(id, { hurt: isHurt = false } = {}) {
      id = String(id);
      const key = isHurt ? `${id}:hurt` : id;
      if (cache[key]) return cache[key];
      const known = BY_ID.get(id);
      if (!known) return frame(NOBODY);
      if (!DRAWN[known.set]) { load(known.set); return frame(NOBODY, ` data-avatar-pic="${key}"`); }
      const draw = AV.styles[known.set];
      return (cache[key] = frame(draw ? draw(id, isHurt) : painted(id, isHurt)));
    },
    // Called by the file of a set: make gets the helpers and returns { id: [creature, thing] }.
    add(set, make) {
      DRAWN[set] = make(HELPERS);
      if (typeof document === 'undefined') return;
      for (const el of document.querySelectorAll('svg[data-avatar-pic]')) {
        const [id, isHurt] = el.dataset.avatarPic.split(':');
        if (BY_ID.get(id).set === set) el.outerHTML = AV.svg(id, { hurt: !!isHurt });
      }
    },
    // The styles of the other sets: { set: (id, hurt) => the inside of the SVG }. Without one it is painted.
    styles: {},
    // What a style draws: the shapes of an avatar in painting order, without colour or ink. part says what a
    // shape belongs to (under, animal, face, over, paws), pal holds its colours by role.
    parts(id, isHurt = false) {
      const c = compose(id);
      if (!c) return null;
      const mood = isHurt ? 'hurt' : c.mood;
      const face = isHurt ? lids(c.anchors.eyes, 'hurt').map((s) => [s, c.a.pal]) : c.face;
      const mouth = (s) => (s[0] === 'g' ? [s[0], s[1], s[2].map(mouth)] : s[2] === 'smile' ? [s[0], { d: mouthOf(s[1].d, mood) }, s[2]] : s);
      const group = (list, part) => list.map(([shape, pal]) => ({ shape: mouth(shape), pal, part }));
      return { id: c.id, coat: c.a.coat || 'skin', robot: !!c.a.robot, inks: c.a.inks, side: c.t.side, seed: hashOf(c.id), head: c.head, eyes: c.anchors.eyes, mouth: c.anchors.mouth, neck: c.anchors.neck,
        shapes: [...group(c.under, 'under'), ...group(c.animal, 'animal'), ...group(face, 'face'), ...group(c.over, 'over'), ...group(c.paws, 'paws')] };
    },
  };
  if (typeof window !== 'undefined') window.VLAvatars = AV;
  if (typeof module !== 'undefined') module.exports = AV;
})();
