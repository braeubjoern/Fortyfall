// Short explanations of Magic words, part 1. A classic script for the browser
// and a CommonJS module for Node; the entries are pushed to VLKeywordParts.
(function () {
  'use strict';

  const LIST = [
    {
      id: 'adapt', name: 'Adapt', de: 'Adaptieren',
      text: {
        en: 'If it has no +1/+1 counters, put N +1/+1 counters on it.',
        de: 'Hat sie keine +1/+1-Marken, lege N +1/+1-Marken auf sie.',
      },
    },
    {
      id: 'afterlife', name: 'Afterlife', de: 'Seelenwandlung',
      text: {
        en: 'When it dies, create N creatures as shown on the card.',
        de: 'Stirbt diese Kreatur, erzeuge N Spielsteine, wie auf der Karte angegeben.',
      },
    },
    {
      id: 'alliance', name: 'Alliance', de: 'Allianz',
      text: {
        en: 'Triggers when another creature enters the battlefield under your control.',
        de: 'Löst aus, wenn eine andere Kreatur unter deiner Kontrolle ins Spiel kommt.',
      },
    },
    {
      id: 'ascend', name: 'Ascend', de: 'Aufstieg',
      text: {
        en: 'With ten or more permanents under your control, you gain the blessing of the city and keep it throughout the rest of the game.',
        de: 'Kontrollierst du zehn oder mehr bleibende Karten, erhältst du den Stadtsegen für den Rest des Spiels.',
      },
    },
    {
      id: 'assist', name: 'Assist', de: 'Assistenz',
      text: {
        en: 'Another player may pay any part of the generic mana in this spell\'s cost.',
        de: 'Ein anderer Spieler darf das generische Mana dieses Zauberspruchs ganz oder teilweise zahlen.',
      },
    },
    {
      id: 'banding', name: 'Banding', de: 'Bündnisfähigkeit',
      text: {
        en: 'Creatures with banding may attack as a band, blocked as one group. The banding player decides how combat damage taken by the band is divided.',
        de: 'Kreaturen mit Bündnisfähigkeit greifen als Gruppe an und werden als Gruppe geblockt. Die Bündnisfähigkeit-Seite teilt den Kampfschaden auf.',
      },
    },
    {
      id: 'battalion', name: 'Battalion', de: 'Bataillon',
      text: {
        en: 'Triggers when this creature attacks alongside at least two other creatures you control.',
        de: 'Löst aus, wenn diese Kreatur mit mindestens zwei anderen Kreaturen unter deiner Kontrolle angreift.',
      },
    },
    {
      id: 'bestow', name: 'Bestow', de: 'Göttergabe',
      text: {
        en: 'You may cast this as an Aura for its bestow cost. If it is not attached to a creature, it becomes a creature itself.',
        de: 'Du darfst sie für ihre Göttergabe-Kosten als Aura wirken. Ist sie nicht an einer Kreatur, wird sie selbst zur Kreatur.',
      },
    },
    {
      id: 'bloodrush', name: 'Bloodrush', de: 'Blutrausch',
      text: {
        en: 'Pay the cost and discard this card: an attacking creature gets the printed bonus until the turn ends.',
        de: 'Zahle die Kosten und wirf diese Karte ab: Eine angreifende Kreatur erhält bis zum Ende des Zuges den aufgedruckten Bonus.',
      },
    },
    {
      id: 'bushido', name: 'Bushido', de: 'Bushido',
      text: {
        en: 'Whenever it blocks or is blocked, it gets +N/+N until the turn ends.',
        de: 'Immer wenn sie blockt oder geblockt wird, erhält sie bis zum Zugende +N/+N.',
      },
    },
    {
      id: 'cast', name: 'Cast', de: 'Wirken', deForms: ['wirke', 'wirkst'], common: true, forms: ['Casts', 'Casting'],
      text: {
        en: 'You play a card as a spell and pay what it asks you to pay.',
        de: 'Du wirkst einen Zauberspruch von einer Karte und zahlst ihre Kosten.',
      },
    },
    {
      id: 'changeling', name: 'Changeling', de: 'Wandelwicht',
      text: {
        en: 'This card is treated as every creature type, wherever it is.',
        de: 'Diese Karte zählt als jeder Kreaturentyp, egal wo sie ist.',
      },
    },
    {
      id: 'choose-a-background', name: 'Choose a background', de: 'Wähle einen Hintergrund',
      text: {
        en: 'You may pick a Background enchantment as your second commander alongside your main commander.',
        de: 'Du darfst eine Hintergrund-Verzauberung als zweiten Kommandeur neben deinem Hauptkommandeur wählen.',
      },
    },
    {
      id: 'cleave', name: 'Cleave', de: 'Abspalten',
      text: {
        en: 'You may cast it for a special cleave cost. Then the parts printed in square brackets do not apply.',
        de: 'Du darfst sie für ihre Abspalten-Kosten wirken. Die Teile in eckigen Klammern gelten dann nicht.',
      },
    },
    {
      id: 'collect-evidence', name: 'Collect evidence', de: 'Beweissicherung',
      text: {
        en: 'Exile cards from your graveyard with a combined mana value of at least N.',
        de: 'Schicke Karten mit einem gesamten Manawert von mindestens N aus deinem Friedhof ins Exil.',
      },
    },
    {
      id: 'constellation', name: 'Constellation', de: 'Konstellation',
      text: {
        en: 'Triggers when this or another enchantment enters the battlefield under your control.',
        de: 'Löst aus, wenn diese oder eine andere Verzauberung unter deiner Kontrolle ins Spiel kommt.',
      },
    },
    {
      id: 'corrupted', name: 'Corrupted', de: 'Verdorben',
      text: {
        en: 'You are corrupted when you have three or more poison counters.',
        de: 'Du bist verderbt, wenn du mindestens drei Giftmarken hast.',
      },
    },
    {
      id: 'coven', name: 'Coven', de: 'Hexenzirkel',
      text: {
        en: 'Count the different powers among creatures you control. Three or more make this effect apply.',
        de: 'Zähle die verschiedenen Stärken unter deinen Kreaturen. Bei mindestens drei davon wirkt dieser Effekt.',
      },
    },
    {
      id: 'cumulative-upkeep', name: 'Cumulative upkeep', de: 'Kumulative Versorgung',
      text: {
        en: 'At your upkeep, add an age counter. Then pay the upkeep cost once per age counter, or sacrifice this permanent.',
        de: 'Zu Beginn deines Versorgungssegments legst du eine Altersmarke darauf. Zahle dann die Kosten für jede Marke, sonst opferst du sie.',
      },
    },
    {
      id: 'daybound', name: 'Daybound', de: 'Tagaktiv', deForms: ['Nachtaktiv'],
      text: {
        en: 'When the active player casts no spell on their own turn, night comes next turn.',
        de: 'Wirkt der aktive Spieler in seinem Zug keinen Zauberspruch, kommt im nächsten Zug die Nacht.',
      },
    },
    {
      id: 'delve', name: 'Delve', de: 'Wühlen',
      text: {
        en: 'While casting, exile cards from your graveyard. Each exiled card pays one generic mana of the cost.',
        de: 'Beim Wirken schicke Karten aus deinem Friedhof ins Exil. Jede solche Karte zahlt ein generisches Mana der Kosten.',
      },
    },
    {
      id: 'destroy', name: 'Destroy', de: 'Zerstören', deForms: ['zerstöre', 'zerstört'], common: true, forms: ['Destroys', 'Destroyed', 'Destroying'],
      text: {
        en: 'Remove a permanent from play into the graveyard of its owner.',
        de: 'Zerstöre eine bleibende Karte: Sie kommt auf den Friedhof ihres Besitzers.',
      },
    },
    {
      id: 'devour', name: 'Devour', de: 'Verschlingen',
      text: {
        en: 'As it enters, sacrifice any number of creatures. It gets N +1/+1 counters for each one sacrificed.',
        de: 'Du darfst beim Ins-Spiel-Kommen beliebig viele Kreaturen opfern. Sie erhält für jede geopferte Kreatur N +1/+1-Marken.',
      },
    },
    {
      id: 'discover', name: 'Discover', de: 'Entdeckung', forms: ['Discovers', 'Discovered'],
      text: {
        en: 'Take cards off the top of your library until a nonland card with mana value N or less appears. Cast it while skipping its mana cost, or keep it in your hand.',
        de: 'Schicke Karten von deiner Bibliothek oben ins Exil, bis eine Nichtlandkarte mit Manawert bis N kommt. Wirke sie ohne zu zahlen oder nimm sie auf die Hand.',
      },
    },
    {
      id: 'domain', name: 'Domain', de: 'Domäne',
      text: {
        en: 'Counts how many different basic land types you control. More types usually make the effect stronger.',
        de: 'Zählt, wie viele verschiedene Standardlandtypen du kontrollierst. Mehr Typen machen den Effekt meist stärker.',
      },
    },
    {
      id: 'dredge', name: 'Dredge', de: 'Ausgraben',
      text: {
        en: 'You may mill N instead of drawing a card. Doing so lets this leave your graveyard for your hand.',
        de: 'Statt zu ziehen darfst du N Karten von oben in deinen Friedhof legen. Dann wechselt diese Karte vom Friedhof auf deine Hand.',
      },
    },
    {
      id: 'embalm', name: 'Embalm', de: 'Einbalsamieren',
      text: {
        en: 'As a sorcery, activate this from your graveyard for its cost, exiling it to create a copy as the card says.',
        de: 'Aktiviere sie nur wie eine Hexerei von deinem Friedhof für ihre Kosten, schicke sie ins Exil und erzeuge eine Spielsteinkopie laut Karte.',
      },
    },
    {
      id: 'enlist', name: 'Enlist', de: 'Abkommandieren',
      text: {
        en: 'As it attacks, tap a creature you control that is not attacking and has no summoning sickness. Add that power to this creature until end of turn.',
        de: 'Wenn sie angreift, tappe eine ungetappte, nicht angreifende Kreatur von dir ohne Beschwörungskrankheit. Sie erhält dafür bis zum Zugende Stärke in ihrer Höhe.',
      },
    },
    {
      id: 'epic', name: 'Epic', de: 'Episch',
      text: {
        en: 'Once cast, no more spells from you this game. At every upkeep it copies itself, and you may aim that copy differently.',
        de: 'Nach dem Wirken darfst du in diesem Spiel nie wieder einen Zauberspruch wirken. Zu Beginn jedes Versorgungssegments kopiert er sich; du darfst Ziele neu wählen.',
      },
    },
    {
      id: 'eternalize', name: 'Eternalize', de: 'Verewigen',
      text: {
        en: 'As a sorcery, activate this from your graveyard for its cost, exiling it to create a copy as described on the card.',
        de: 'Aktiviere sie nur wie eine Hexerei von deinem Friedhof für ihre Kosten, schicke sie ins Exil und erzeuge eine Spielsteinkopie laut Karte.',
      },
    },
    {
      id: 'exalted', name: 'Exalted', de: 'Edelmut',
      text: {
        en: 'When one of your creatures attacks by itself, it gains +1/+1 until the turn ends.',
        de: 'Greift eine Kreatur unter deiner Kontrolle allein an, erhält sie bis zum Zugende +1/+1.',
      },
    },
    {
      id: 'exile', name: 'Exile', de: 'Ins Exil schicken', deForms: ['schicke ins Exil'], common: true, forms: ['Exiles', 'Exiled', 'Exiling'],
      text: {
        en: 'Move something out of the game into the exile zone.',
        de: 'Schicke etwas aus dem Spiel ins Exil.',
      },
    },
    {
      id: 'extort', name: 'Extort', de: 'Abnötigen',
      text: {
        en: 'Paying one white or black mana is optional each time you cast a spell. Then every opponent loses 1 life, while you gain the same amount.',
        de: 'Wirkst du einen Zauberspruch, darfst du ein weißes oder schwarzes Mana zahlen; jeder Gegner verliert dann 1 Leben und du gewinnst so viel.',
      },
    },
    {
      id: 'fateful-hour', name: 'Fateful hour', de: 'Schicksalsstunde',
      text: {
        en: 'This works only while you have ten or less life.',
        de: 'Das wirkt nur, solange du höchstens zehn Leben hast.',
      },
    },
    {
      id: 'fear', name: 'Fear', de: 'Furcht',
      text: {
        en: 'Only black creatures and artifact creatures may block it.',
        de: 'Nur schwarze Kreaturen und Artefaktkreaturen dürfen sie blocken.',
      },
    },
    {
      id: 'first-strike', name: 'First strike', de: 'Erstschlag',
      text: {
        en: 'It deals combat damage earlier than creatures without this ability.',
        de: 'Im Kampf fügt sie Kampfschaden zu, bevor Kreaturen ohne Erstschlag das tun.',
      },
    },
    {
      id: 'flashback', name: 'Flashback', de: 'Rückblende',
      text: {
        en: 'Cast it once more from your graveyard by paying the flashback cost, then exile it.',
        de: 'Du darfst sie von deinem Friedhof für die Rückblende-Kosten wirken; danach schickst du sie ins Exil.',
      },
    },
    {
      id: 'for-mirrodin', name: 'For Mirrodin!', de: 'Für Mirrodin!',
      text: {
        en: 'When this Equipment enters, create the creature described on the card and attach this Equipment to it.',
        de: 'Wenn diese Ausrüstung ins Spiel kommt, erzeuge den auf der Karte beschriebenen Spielstein und lege die Ausrüstung an ihn an.',
      },
    },
    {
      id: 'forestcycling', name: 'Forestcycling', de: 'Waldumwandlung',
      text: {
        en: 'Pay its cycling cost and discard this card, then look through your library for a Forest to take into your hand.',
        de: 'Zahle ihre Kosten, wirf diese Karte ab und suche in deiner Bibliothek nach einem Wald für deine Hand.',
      },
    },
    {
      id: 'freerunning', name: 'Freerunning', de: 'Parkour',
      text: {
        en: 'If an Assassin or your commander hit a player in combat this turn, cast it for its freerunning cost.',
        de: 'Hat eine Assassine oder dein Kommandeur in diesem Zug einem Spieler Kampfschaden zugefügt, wirke sie für ihre Parkour-Kosten.',
      },
    },
    {
      id: 'goad', name: 'Goad', de: 'Anstacheln', forms: ['Goaded'], deForms: ['angestachelt', 'stachle'],
      text: {
        en: 'Until your next turn, it has to attack every combat it can, choosing an opponent other than you when possible.',
        de: 'Bis zu deinem nächsten Zug muss sie in jedem Kampf angreifen, wenn sie kann, und dabei einen anderen Spieler als dich wählen, wenn möglich.',
      },
    },
    {
      id: 'harmonize', name: 'Harmonize', de: 'Harmonisieren',
      text: {
        en: 'From your graveyard, cast it for the harmonize cost. You may tap one creature to pay less generic mana, by its power. Then exile it.',
        de: 'Wirke sie aus deinem Friedhof für die Harmonisieren-Kosten. Eine getappte Kreatur senkt sie um ihre Stärke. Danach geht sie ins Exil.',
      },
    },
    {
      id: 'hellbent', name: 'Hellbent', de: 'Versessenheit',
      text: {
        en: 'It works while you hold no cards in your hand.',
        de: 'Es wirkt, solange du keine Karten auf der Hand hast.',
      },
    },
    {
      id: 'hidden-agenda', name: 'Hidden agenda',
      text: {
        en: 'At the start, this conspiracy waits in the command zone face down while you secretly note a card name. Expose it whenever you like and announce that name.',
        de: 'Diese Verschwörung beginnt verdeckt in der Befehlszone, und du wählst heimlich einen Kartennamen. Lege sie jederzeit offen und nenne den Namen.',
      },
    },
    {
      id: 'impending', name: 'Impending', de: 'Unheilsdrohend',
      text: {
        en: 'Cast for the impending cost, it arrives with N time counters and is no creature until the last one is gone. Remove one at each of your end steps.',
        de: 'Für die Unheilsdrohend-Kosten gewirkt, kommt sie mit N Zeitmarken und ist keine Kreatur, bis die letzte weg ist. Entferne in jedem deiner Endsegmente eine.',
      },
    },
    {
      id: 'incubate', name: 'Incubate', de: 'Inkubieren',
      text: {
        en: 'Create an Incubator carrying N +1/+1 counters, which later transforms into a creature.',
        de: 'Erzeuge einen Inkubator-Spielstein mit N +1/+1-Marken. Er kann sich später in eine Kreatur verwandeln.',
      },
    },
    {
      id: 'investigate', name: 'Investigate', de: 'Nachforschungen', forms: ['Investigates', 'Investigated', 'Investigating'],
      text: {
        en: 'Make a Clue artifact. Sacrificing it for its cost lets you draw a card.',
        de: 'Erzeuge einen Hinweis-Spielstein. Opfere ihn für seine Kosten, um eine Karte zu ziehen.',
      },
    },
    {
      id: 'job-select', name: 'Job select', de: 'Auftragsauswahl',
      text: {
        en: 'When this Equipment enters, make the creature named on the card, then attach this Equipment to it.',
        de: 'Wenn diese Ausrüstung ins Spiel kommt, erzeuge den auf der Karte genannten Spielstein und lege die Ausrüstung an ihn an.',
      },
    },
    {
      id: 'kicker', name: 'Kicker', de: 'Bonus',
      text: {
        en: 'You may pay an additional cost as you cast it, which can enable its kicker effects.',
        de: 'Du darfst beim Wirken zusätzliche Kosten zahlen, damit die Bonuseffekte wirken.',
      },
    },
    {
      id: 'landfall', name: 'Landfall', de: 'Landung',
      text: {
        en: 'Triggers when a land enters the battlefield under your control.',
        de: 'Löst aus, wenn ein Land unter deiner Kontrolle ins Spiel kommt.',
      },
    },
    {
      id: 'lieutenant', name: 'Lieutenant', de: 'Leutnant',
      text: {
        en: 'Works while you control your commander.',
        de: 'Wirkt, solange du deinen Kommandeur kontrollierst.',
      },
    },
    {
      id: 'living-weapon', name: 'Living weapon', de: 'Lebende Waffe',
      text: {
        en: 'When this Equipment enters, create the creature described on the card and attach this Equipment to it.',
        de: 'Wenn diese Ausrüstung ins Spiel kommt, erzeuge den auf der Karte beschriebenen Spielstein und lege die Ausrüstung an ihn an.',
      },
    },
    {
      id: 'megamorph', name: 'Megamorph', de: 'Megamorph',
      text: {
        en: 'A face-down 2/2 can be cast for three generic mana. Turning it face up for its megamorph cost also adds a +1/+1 counter on it.',
        de: 'Du darfst sie verdeckt als 2/2-Kreatur für drei generische Mana wirken. Decke sie für ihre Megamorph-Kosten auf und lege eine +1/+1-Marke dazu.',
      },
    },
    {
      id: 'mentor', name: 'Mentor', de: 'Mentor',
      text: {
        en: 'A chosen attacking creature with lower power receives a +1/+1 counter from its attack.',
        de: 'Von ihrem Angriff erhält eine gewählte angreifende Kreatur mit kleinerer Stärke eine +1/+1-Marke.',
      },
    },
    {
      id: 'miracle', name: 'Miracle', de: 'Mirakulum',
      text: {
        en: 'If this is the first card you draw in a turn, you may cast it at once for its miracle cost.',
        de: 'Ist sie die erste Karte, die du in einem Zug ziehst, darfst du sie sofort für ihre Mirakulum-Kosten wirken.',
      },
    },
    {
      id: 'morbid', name: 'Morbid', de: 'Morbide',
      text: {
        en: 'Refers to a creature dying: it triggers on a death, or checks whether one died this turn.',
        de: 'Bezieht sich auf Kreaturen, die sterben oder in diesem Zug gestorben sind.',
      },
    },
    {
      id: 'mountaincycling', name: 'Mountaincycling', de: 'Gebirgsumwandlung',
      text: {
        en: 'Pay its cycling cost and discard this card, then look through your library for a Mountain for your hand.',
        de: 'Zahle ihre Kosten und wirf diese Karte ab, dann suche in deiner Bibliothek nach einem Gebirge für deine Hand.',
      },
    },
    {
      id: 'myriad', name: 'Myriad', de: 'Myriade',
      text: {
        en: 'On attacking, for every opponent except the defending player, you may make a tapped copy attacking them or their planeswalker. Exile those copies after combat.',
        de: 'Beim Angriff darfst du für jeden Gegner außer dem Verteidiger eine getappte Kopie gegen ihn oder seine Planeswalker angreifen lassen. Schicke danach ins Exil.',
      },
    },
    {
      id: 'offering', name: 'Offering', de: 'Opfergabe',
      text: {
        en: 'Cast it like an instant by sacrificing a creature of the named type and paying the mana difference between the two.',
        de: 'Du darfst sie wie einen Spontanzauber wirken, wenn du eine Kreatur des genannten Typs opferst und die Manakostendifferenz zahlst.',
      },
    },
    {
      id: 'outlast', name: 'Outlast', de: 'Standhaft',
      text: {
        en: 'Tap this creature for its outlast cost to add a +1/+1 counter, only at sorcery speed.',
        de: 'Tappe diese Kreatur für ihre Kosten und lege eine +1/+1-Marke darauf, nur wie eine Hexerei.',
      },
    },
    {
      id: 'partner-with', name: 'Partner with',
      text: {
        en: 'When it enters, target a player: they may find the creature named after Partner with in their library, take it into hand, and shuffle.',
        de: 'Kommt sie ins Spiel, wähle einen Spieler als Ziel: Er darf die nach Partner with benannte Kreatur in seiner Bibliothek finden, auf die Hand nehmen und mischen.',
      },
    },
    {
      id: 'plainscycling', name: 'Plainscycling', de: 'Ebenenumwandlung',
      text: {
        en: 'Pay its cycling cost and discard this card, then look through your library for a Plains for your hand.',
        de: 'Zahle ihre Kosten und wirf diese Karte ab, dann suche in deiner Bibliothek nach einer Ebene für deine Hand.',
      },
    },
    {
      id: 'plot', name: 'Plot', de: 'Aushecken', deForms: ['ausgeheckt'],
      text: {
        en: 'Pay the plot cost and exile it from your hand. On a later turn you may cast it for free, like a sorcery.',
        de: 'Zahle die Aushecken-Kosten und schicke sie aus deiner Hand ins Exil. In einem späteren Zug wirkst du sie kostenlos, nur wie eine Hexerei.',
      },
    },
    {
      id: 'prototype', name: 'Prototype', de: 'Prototyp',
      text: {
        en: 'Cast it for its prototype cost to get the alternate mana cost, color and size printed on the card. It keeps abilities and types.',
        de: 'Wirke sie für ihre Prototyp-Kosten mit den aufgedruckten alternativen Werten. Fähigkeiten und Typen bleiben gleich.',
      },
    },
    {
      id: 'prowl', name: 'Prowl', de: 'Beutezug',
      text: {
        en: 'If a creature shares any creature type with this card and hit a player in combat this turn, you may cast it for its prowl cost.',
        de: 'Hat in diesem Zug eine Kreatur, die einen Kreaturentyp mit dieser Karte teilt, einem Spieler Kampfschaden zugefügt, wirke sie für ihre Beutezug-Kosten.',
      },
    },
    {
      id: 'rampage', name: 'Rampage', de: 'Raserei',
      text: {
        en: 'Whenever it becomes blocked, it gets +N/+N until the turn ends for each blocking creature beyond the first.',
        de: 'Immer wenn sie geblockt wird, erhält sie bis zum Zugende +N/+N für jede blockende Kreatur außer der ersten.',
      },
    },
    {
      id: 'read-ahead', name: 'Read Ahead', de: 'Überblättern',
      text: {
        en: 'Pick a starting chapter when it enters. It gets that many lore counters; skipped chapters never trigger, and it is sacrificed after the last chapter.',
        de: 'Wähle beim Eintritt ein Kapitel. Sie beginnt mit so vielen Kapitelmarken, übersprungene Kapitel lösen nicht aus, und sie wird nach dem letzten Kapitel geopfert.',
      },
    },
    {
      id: 'retrace', name: 'Retrace', de: 'Zurückverfolgen',
      text: {
        en: 'Discard a land card, pay the other costs, and cast this from your graveyard again.',
        de: 'Wirf eine Landkarte ab und zahle die übrigen Kosten, um sie erneut von deinem Friedhof zu wirken.',
      },
    },
    {
      id: 'riot', name: 'Riot', de: 'Aufruhr',
      text: {
        en: 'When it enters, choose a +1/+1 counter or haste for it.',
        de: 'Wenn sie ins Spiel kommt, wähle für sie eine +1/+1-Marke oder Eile.',
      },
    },
    {
      id: 'saddle', name: 'Saddle', de: 'Aufsatteln', forms: ['Saddled'], deForms: ['aufgesattelt'],
      text: {
        en: 'As a sorcery, tap other creatures under your control whose combined power is at least N. This Mount is saddled until the turn ends.',
        de: 'Tappe nur wie eine Hexerei andere Kreaturen unter deiner Kontrolle mit zusammen mindestens N Stärke. Dieses Reittier ist bis zum Zugende gesattelt.',
      },
    },
    {
      id: 'search', name: 'Search', de: 'Durchsuchen', deForms: ['durchsuche', 'durchsucht'], common: true, forms: ['Searches', 'Searched', 'Searching'],
      text: {
        en: 'Look through a library for a card matching the requirements printed on the source card.',
        de: 'Durchsuche eine Bibliothek nach einer Karte passend zu den Vorgaben auf der Karte.',
      },
    },
    {
      id: 'shroud', name: 'Shroud', de: 'Verhüllt',
      text: {
        en: 'It cannot be targeted by spells or abilities at all.',
        de: 'Sie kann nie Ziel von Zaubern oder Fähigkeiten sein.',
      },
    },
    {
      id: 'sneak', name: 'Sneak', de: 'Finte',
      text: {
        en: 'Cast it for its sneak cost if you return an unblocked attacking creature to your hand as blockers are declared. It enters tapped and attacking.',
        de: 'Wirke sie für ihre Finte-Kosten, wenn du im Blockdeklarationssegment einen ungeblockten Angreifer zurücknimmst. Sie kommt getappt und angreifend ins Spiel.',
      },
    },
    {
      id: 'spectacle', name: 'Spectacle', de: 'Spektakel',
      text: {
        en: 'A rival losing life this turn unlocks casting at its spectacle price in place of the regular mana cost.',
        de: 'Hat ein Gegner Leben in diesem Zug verloren, darfst du sie für die Spektakel-Kosten statt der Manakosten wirken.',
      },
    },
    {
      id: 'split-second', name: 'Split second', de: 'Sekundenbruchteil',
      text: {
        en: 'While it is on the stack, nobody can cast spells or activate non-mana abilities.',
        de: 'Solange sie auf dem Stapel liegt, kann niemand Zaubersprüche wirken oder Fähigkeiten aktivieren, die keine Mana-Fähigkeiten sind.',
      },
    },
    {
      id: 'station', name: 'Station', de: 'Stationieren',
      text: {
        en: 'As a sorcery, tap another creature you control and add charge counters matching its power. At N counters, this Spacecraft becomes a creature.',
        de: 'Aktiviere nur wie eine Hexerei: Tappe eine andere Kreatur und lege Ladungsmarken in Höhe ihrer Stärke. Ab N Marken wird dieses Raumschiff zur Kreatur.',
      },
    },
    {
      id: 'strive', name: 'Strive', de: 'Streben',
      text: {
        en: 'For each payment of its strive cost while casting, choose one more target for the spell.',
        de: 'Du darfst seine Streben-Kosten beim Wirken eines Zauberspruchs beliebig oft zahlen und für jede Zahlung ein weiteres Ziel wählen.',
      },
    },
    {
      id: 'surveil', name: 'Surveil', de: 'Überwachen', forms: ['Surveils', 'Surveiled'],
      text: {
        en: 'Inspect N cards from your library front. Any may go to your graveyard; survivors return to the front, order your choice.',
        de: 'Sieh dir N Karten vom Anfang deiner Bibliothek an. Beliebig viele dürfen auf deinen Friedhof wandern; der Rest bleibt in beliebiger Reihenfolge oben.',
      },
    },
    {
      id: 'suspend', name: 'Suspend', de: 'Aussetzen',
      text: {
        en: 'Pay its suspend cost instead of casting it, exiling it with N time counters. Remove one each upkeep; when the last goes, cast it free of mana cost.',
        de: 'Zahle ihre Aussetzkosten statt zu wirken und schicke sie mit N Zeitmarken ins Exil. Entferne je Versorgungssegment eine; ist die letzte weg, wirke sie gratis.',
      },
    },
    {
      id: 'tap', name: 'Tap', de: 'Tappen', deForms: ['tappe', 'tappt', 'getappt'], common: true, forms: ['Taps', 'Tapped', 'Tapping'],
      text: {
        en: 'Turn a permanent sideways, usually to activate its ability or because it attacked.',
        de: 'Tappe eine bleibende Karte seitwärts, meist um ihre Fähigkeit zu nutzen oder weil sie angegriffen hat.',
      },
    },
    {
      id: 'threshold', name: 'Threshold', de: 'Grenzwert',
      text: {
        en: 'Works when you have seven or more cards in your graveyard.',
        de: 'Wirkt, wenn du sieben oder mehr Karten auf deinem Friedhof hast.',
      },
    },
    {
      id: 'training', name: 'Training', de: 'Training',
      text: {
        en: 'When it attacks alongside a creature with greater power, add a +1/+1 counter to it.',
        de: 'Wenn sie mit einer Kreatur mit größerer Stärke angreift, erhält sie eine +1/+1-Marke.',
      },
    },
    {
      id: 'transmute', name: 'Transmute', de: 'Transmutation',
      text: {
        en: 'Discard this card under its transmute ability. Then find a library card sharing its mana value, show it, and add it to your hand.',
        de: 'Wirf diese Karte ab, um Transmutation zu aktivieren. Suche dann eine Karte in deiner Bibliothek mit demselben Manawert, zeige sie und nimm sie auf die Hand.',
      },
    },
    {
      id: 'typecycling', name: 'Typecycling',
      text: {
        en: 'Pay its cost and discard this card to find a card of the named type in your library for your hand.',
        de: 'Zahle die Kosten, wirf diese Karte ab und suche in deiner Bibliothek nach einer Karte des genannten Typs für deine Hand.',
      },
    },
    {
      id: 'undergrowth', name: 'Undergrowth', de: 'Totenwelt',
      text: {
        en: 'Counts the creature cards in your graveyard.',
        de: 'Zählt die Kreaturenkarten in deinem Friedhof.',
      },
    },
    {
      id: 'untap', name: 'Untap', de: 'Enttappen', deForms: ['enttappe', 'enttappt'], common: true, forms: ['Untaps', 'Untapped', 'Untapping'],
      text: {
        en: 'Turn a tapped permanent upright so it can be used again.',
        de: 'Entappe eine bleibende Karte, damit du sie erneut nutzen kannst.',
      },
    },
    {
      id: 'venture-into-the-dungeon', name: 'Venture into the dungeon', de: 'Wage dich ins Gewölbe',
      text: {
        en: 'If you are not yet inside, enter room one; otherwise move ahead to the following room.',
        de: 'Bist du noch nicht im Verlies, betrete Raum eins; sonst rücke in den nächsten Raum vor.',
      },
    },
    {
      id: 'vote', name: 'Vote', de: 'Abstimmen', forms: ['Votes', 'Voted', 'Voting'],
      text: {
        en: 'Every player chooses among the offered options. The option with the most votes takes effect.',
        de: 'Jeder Spieler wählt aus den angebotenen Möglichkeiten. Die Möglichkeit mit den meisten Stimmen gewinnt.',
      },
    },
    {
      id: 'waterbend', name: 'Waterbend', de: 'Wasserbändigen',
      text: {
        en: 'Tap artifacts and creatures you control to help pay a waterbend cost. Each tapped permanent pays one generic mana.',
        de: 'Tappe deine Artefakte und Kreaturen, um beim Zahlen der Wasserbend-Kosten zu helfen. Jede getappte bleibende Karte zahlt ein generisches Mana.',
      },
    },
    {
      id: 'wither', name: 'Wither', de: 'Verdorren',
      text: {
        en: 'It deals damage to creatures as -1/-1 counters instead of marked damage.',
        de: 'Schaden, den sie Kreaturen zufügt, wird zu -1/-1-Marken.',
      },
    },

  ];

  if (typeof window !== 'undefined') (window.VLKeywordParts = window.VLKeywordParts || []).push(LIST);
  if (typeof module !== 'undefined' && module.exports) module.exports = LIST;
})();
