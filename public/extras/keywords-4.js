// Short explanations of Magic words, in English and German.
// N stands for the number behind the word on a card.
(function () {
  'use strict';

  const LIST = [
    {
      id: 'afflict',
      name: 'Afflict',
      de: 'Pestilenz',
      text: {
        en: 'When a creature with this is blocked, the defending player loses N life.',
        de: 'Wenn deine Kreatur mit dieser Fähigkeit geblockt wird, verliert der verteidigende Spieler N Leben.',
      },
    },
    {
      id: 'annihilator',
      name: 'Annihilator',
      de: 'Vernichter',
      text: {
        en: 'When it attacks, the defending player must sacrifice N permanents.',
        de: 'Wenn deine Kreatur mit dieser Fähigkeit angreift, muss der verteidigende Spieler N bleibende Karten opfern.',
      },
    },
    {
      id: 'backup',
      name: 'Backup',
      de: 'Hilfestellung',
      text: {
        en: 'When this enters, put N +1/+1 counters on a creature you choose. If it is another creature, it also gains the ability printed here until end of turn.',
        de: 'Kommt sie ins Spiel, lege N +1/+1-Marken auf eine Kreatur deiner Wahl. Eine andere Kreatur erhält bis zum Ende des Zuges auch ihre Fähigkeiten.',
      },
    },
    {
      id: 'behold',
      name: 'Behold',
      text: {
        en: 'Behold a type means you choose a permanent of that type you control or reveal a card of that type from your hand.',
        de: 'Behold für einen Typ heißt: Du wählst eine bleibende Karte dieses Typs deiner Kontrolle oder zeigst eine Karte dieses Typs aus deiner Hand offen.',
      },
    },
    {
      id: 'bolster',
      name: 'Bolster',
      de: 'Kräftigung',
      text: {
        en: 'Put N +1/+1 counters on your creature with the lowest toughness. If several tie, you choose one.',
        de: 'Lege N +1/+1-Marken auf deine Kreatur mit der geringsten Widerstandskraft. Bei Gleichstand wählst du eine.',
      },
    },
    {
      id: 'convoke',
      name: 'Convoke',
      de: 'Einberufen',
      text: {
        en: 'Tap your creatures while casting to help pay. Each tapped creature pays for one generic mana or one mana of its own color.',
        de: 'Tappe beim Wirken deine Kreaturen, um mitzuzahlen. Jede zahlt ein generisches Mana oder ein Mana ihrer Farbe.',
      },
    },
    {
      id: 'crew',
      name: 'Crew',
      de: 'Bemannen',
      text: {
        en: 'Tap creatures you control totalling at least N power. The Vehicle then becomes a creature until end of turn.',
        de: 'Tappe Kreaturen deiner Kontrolle mit zusammen mindestens N Stärke. Das Fahrzeug wird dann bis zum Ende des Zuges zu einer Kreatur.',
      },
    },
    {
      id: 'delirium',
      name: 'Delirium',
      de: 'Delirium',
      text: {
        en: 'This ability word means the effect needs four or more different card types among the cards in your graveyard.',
        de: 'Dieses Fähigkeitswort bedeutet: Der Effekt braucht vier oder mehr verschiedene Kartentypen in deinem Friedhof.',
      },
    },
    {
      id: 'devoid',
      name: 'Devoid',
      de: 'Fahl',
      text: {
        en: 'This card is colorless, even though its cost may show colored mana. You still pay those costs with mana of that color.',
        de: 'Diese Karte ist fahl, auch wenn ihre Kosten farbige Symbole zeigen. Diese Kosten zahlst du trotzdem mit Mana der gezeigten Farbe.',
      },
    },
    {
      id: 'doctors-companion',
      name: 'Doctor\'s companion',
      de: 'Begleiter des Doctors',
      text: {
        en: 'This card can be your second commander, as long as the other commander is the Doctor.',
        de: 'Diese Karte kann dein zweiter Kommandeur sein, solange der andere Kommandeur der Doktor ist.',
      },
    },
    {
      id: 'eerie',
      name: 'Eerie',
      de: 'Unheimlich',
      text: {
        en: 'This ability word marks effects that trigger when an enchantment enters under your control or a Room becomes fully unlocked.',
        de: 'Dieses Fähigkeitswort markiert Effekte, die auslösen, wenn eine Verzauberung unter deiner Kontrolle ins Spiel kommt oder ein Raum ganz freigeschaltet wird.',
      },
    },
    {
      id: 'endure',
      name: 'Endure',
      de: 'Überdauern',
      deForms: ['überdauert'],
      text: {
        en: 'Choose: it gets N +1/+1 counters, or you create a white N/N Spirit creature token.',
        de: 'Wähle: Sie erhält N +1/+1-Marken, oder du erzeugst einen weißen N/N-Geist-Spielstein.',
      },
    },
    {
      id: 'escape',
      name: 'Escape',
      de: 'Befreiung',
      text: {
        en: 'You may cast this from your graveyard if you pay its escape cost.',
        de: 'Du darfst diese Karte aus deinem Friedhof wirken, wenn du ihre Befreiungskosten zahlst.',
      },
    },
    {
      id: 'exhaust',
      name: 'Exhaust',
      de: 'Überstrapazieren',
      text: {
        en: 'An exhaust ability can be activated only once in the whole game.',
        de: 'Eine Überstrapazieren-Fähigkeit darf im ganzen Spiel nur einmal von dir aktiviert werden.',
      },
    },
    {
      id: 'fading',
      name: 'Fading',
      de: 'Schwund',
      text: {
        en: 'It enters with N fade counters. Each upkeep, remove one. If you cannot remove one, sacrifice it.',
        de: 'Sie kommt mit N Verblassen-Marken ins Spiel. Im Versorgungssegment entfernst du eine. Kannst du keine entfernen, opfere sie.',
      },
    },
    {
      id: 'firebending',
      name: 'Firebending',
      de: 'Feuerbändigen',
      text: {
        en: 'When it attacks, you get N red mana that lasts until combat ends.',
        de: 'Greift sie an, erhältst du N rotes Mana, das bis zum Ende des Kampfes bleibt.',
      },
    },
    {
      id: 'food',
      name: 'Food',
      de: 'Speise-Spielstein',
      text: {
        en: 'Sacrifice a Food token by paying 2 and tapping it to gain 3 life.',
        de: 'Zahle 2 Mana, tappe und opfere einen Speise-Spielstein: Du gewinnst 3 Leben.',
      },
    },
    {
      id: 'formidable',
      name: 'Formidable',
      de: 'Gewaltig',
      text: {
        en: 'Works when your creatures have a total power of 8 or more.',
        de: 'Wirkt, wenn deine Kreaturen zusammen mindestens Stärke 8 haben.',
      },
    },
    {
      id: 'gravestorm',
      name: 'Gravestorm',
      de: 'Gräbersturm',
      text: {
        en: 'When you cast this, make one extra copy for each permanent that left the battlefield for a graveyard this turn.',
        de: 'Wenn du einen Zauberspruch wirkst, wird für jede bleibende Karte, die in diesem Zug aus dem Spiel in einen Friedhof kam, eine Kopie erstellt.',
      },
    },
    {
      id: 'hexproof-from',
      name: 'Hexproof from',
      de: 'Fluchsicher vor',
      text: {
        en: 'Spells and abilities with the named quality cannot target it.',
        de: 'Gegnerische Zaubersprüche und Fähigkeiten mit der genannten Eigenschaft können sie nicht als Ziel haben.',
      },
    },
    {
      id: 'increment',
      name: 'Increment',
      de: 'Inkrement',
      text: {
        en: 'When you cast a spell, this grows by one counter if you spent more mana than its power or toughness.',
        de: 'Wenn du einen Zauberspruch wirkst, erhält sie eine +1/+1-Marke, wenn du mehr Mana ausgegeben hast als ihre Stärke oder Widerstandskraft.',
      },
    },
    {
      id: 'intimidate',
      name: 'Intimidate',
      de: 'Einschüchtern',
      text: {
        en: 'Only artifact creatures or creatures sharing a color with it can block it.',
        de: 'Nur Artefaktkreaturen oder Kreaturen, die eine Farbe mit ihr teilen, können sie blocken.',
      },
    },
    {
      id: 'jump-start',
      name: 'Jump-start',
      de: 'Katalyse',
      text: {
        en: 'You can cast this from your graveyard if you discard a card and pay its other costs. After that, it is exiled.',
        de: 'Du kannst diese Karte aus deinem Friedhof wirken, wenn du eine Karte abwirfst und ihre sonstigen Kosten zahlst. Danach schickst du sie ins Exil.',
      },
    },
    {
      id: 'level-up',
      name: 'Level Up',
      de: 'Stufe aufsteigen',
      text: {
        en: 'Pay the cost to put a level counter on it, only as a sorcery. The counters decide which level text applies.',
        de: 'Zahle die Kosten, um eine Level-Marke darauf zu legen, nur als Hexerei. Die Marken bestimmen, welcher Leveltext für dich gilt.',
      },
    },
    {
      id: 'manifest',
      name: 'Manifest',
      de: 'Manifestiere',
      text: {
        en: 'A library\'s top card goes onto the battlefield face down as a 2/2 creature. If it hides a creature card, paying its mana cost turns it face up.',
        de: 'Die oberste Karte einer Bibliothek kommt verdeckt als 2/2-Kreatur ins Spiel. Ist sie eine Kreatur, kannst du sie für ihre Manakosten aufdecken.',
      },
    },
    {
      id: 'menace',
      name: 'Menace',
      de: 'Bedrohlich',
      deForms: ['Bedrohlichkeit'],
      text: {
        en: 'It can be blocked only by two or more creatures.',
        de: 'Nur zwei oder mehr Kreaturen zusammen können sie blocken.',
      },
    },
    {
      id: 'play',
      name: 'Play',
      de: 'Spielen',
      deForms: ['spiele', 'gespielt'],
      common: true,
      text: {
        en: 'To play a card means to cast a spell or play a land.',
        de: 'Du spielst eine Karte, indem du einen Zauberspruch wirkst oder ein Land spielst.',
      },
    },
    {
      id: 'rally',
      name: 'Rally',
      de: 'Zusammenkunft',
      text: {
        en: 'This ability word marks effects that trigger when an Ally enters under your control.',
        de: 'Dieses Fähigkeitswort markiert Effekte, die auslösen, wenn ein Verbündeter unter deiner Kontrolle ins Spiel kommt.',
      },
    },
    {
      id: 'recover',
      name: 'Recover',
      de: 'Bergung',
      text: {
        en: 'If a creature of yours moves from the battlefield to your graveyard, you may pay the printed cost to return this card to your hand. Otherwise, it is exiled.',
        de: 'Wenn eine Kreatur aus dem Spiel in deinen Friedhof kommt, darfst du die Kosten zahlen und sie zurücknehmen. Sonst schickst du sie ins Exil.',
      },
    },
    {
      id: 'replicate',
      name: 'Replicate',
      de: 'Reproduktion',
      text: {
        en: 'When you cast this, make extra copies equal to the number of times you paid its replicate cost. Each copy may get new targets.',
        de: 'Wenn du diesen Zauberspruch wirkst, wird eine Kopie für jedes Mal erstellt, das du die Kosten bezahlt hast. Jede Kopie darf neue Ziele erhalten.',
      },
    },
    {
      id: 'sacrifice',
      name: 'Sacrifice',
      de: 'Opfern',
      deForms: ['opfere', 'geopfert'],
      common: true,
      text: {
        en: 'Sacrifice means putting a permanent you control into your graveyard, often as a cost or effect.',
        de: 'Opfern heißt, eine bleibende Karte deiner Kontrolle in deinen Friedhof zu legen, oft als Kosten oder Effekt.',
      },
    },
    {
      id: 'shadow',
      name: 'Shadow',
      de: 'Irrealität',
      text: {
        en: 'It can only block or be blocked by creatures with shadow. Other creatures cannot block it, and it cannot block them.',
        de: 'Sie kann nur Kreaturen mit Irrealität blocken und nur von ihnen geblockt werden.',
      },
    },
    {
      id: 'soulshift',
      name: 'Soulshift',
      de: 'Seelenwanderung',
      text: {
        en: 'When this creature dies, you may put a Spirit card from your graveyard back into your hand, provided its mana value is N or less.',
        de: 'Wenn sie stirbt, darfst du eine Geist-Karte aus deinem Friedhof in deine Hand zurücknehmen, wenn ihr Manawert N oder weniger beträgt.',
      },
    },
    {
      id: 'start-your-engines',
      name: 'Start your engines!',
      de: 'Starte die Motoren!',
      text: {
        en: 'You start with speed 1. Once in each of your turns, it rises by one when an opponent loses life, up to 4.',
        de: 'Du beginnst mit Geschwindigkeit 1. Einmal in jedem deiner Züge steigt sie um eins, wenn ein Gegner Leben verliert, höchstens auf 4.',
      },
    },
    {
      id: 'surge',
      name: 'Surge',
      de: 'Schwall',
      text: {
        en: 'If you or a teammate has already cast a spell this turn, you may cast this for its surge cost.',
        de: 'Du darfst diese Karte für ihre Schwall-Kosten wirken, wenn du oder ein Teamkollege in diesem Zug schon einen anderen Zauberspruch gewirkt hat.',
      },
    },
    {
      id: 'toxic',
      name: 'Toxic',
      de: 'Toxisch',
      text: {
        en: 'A player who takes combat damage from this creature gets N poison counters. Ten poison counters lose the game.',
        de: 'Ein Spieler, dem sie Kampfschaden zufügt, erhält N Giftmarken. Mit zehn Giftmarken verliert man.',
      },
    },
    {
      id: 'unleash',
      name: 'Unleash',
      de: 'Entfesselt',
      text: {
        en: 'You may have it enter with a +1/+1 counter. While it has one, it cannot block.',
        de: 'Du darfst sie mit einer +1/+1-Marke ins Spiel kommen lassen. Solange sie eine hat, kann sie nicht blocken.',
      },
    },
    {
      id: 'will-of-the-planeswalkers',
      name: 'Will of the Planeswalkers',
      de: 'Wille der Planeswalker',
      text: {
        en: 'This ability word marks effects that trigger on a vote, where players choose between planeswalk and chaos.',
        de: 'Dieses Fähigkeitswort markiert Effekte, die sich bei einer Abstimmung lösen, in der du zwischen Planeswalk und Chaos wählst.',
      },
    },

  ];

  if (typeof window !== 'undefined') (window.VLKeywordParts = window.VLKeywordParts || []).push(LIST);
  if (typeof module !== 'undefined' && module.exports) module.exports = LIST;
})();
