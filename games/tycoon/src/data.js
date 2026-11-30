// Baltic Tycoon board data (node + browser; pure data). Our own Baltic squares, prices, rents and card texts —
// mechanics of the public-domain "Landlord's Game" genre only; never the trademarked game's names, board or cards.
// Square kinds: go, street, harbour, utility, tax, card (deck: fortune | townhall), jail, park, gojail.
// Street rent: [base, 1 house, 2, 3, 4, hotel]; base rent doubles when one owner holds the whole colour group.
const TycoonBoard = (function () {
  'use strict';
  const GROUPS = {
    brown: { name: 'Border towns', colour: '#8b5a2b', house: 50 },
    sky: { name: 'Vidzeme', colour: '#8fd3f5', house: 50 },
    pink: { name: 'Seaside', colour: '#d63f8c', house: 100 },
    orange: { name: 'Lithuanian towns', colour: '#f28c28', house: 100 },
    red: { name: 'Eastern cities', colour: '#d8413a', house: 150 },
    yellow: { name: 'Coast and islands', colour: '#f2d02e', house: 150 },
    green: { name: 'University towns', colour: '#2e9e4f', house: 200 },
    blue: { name: 'Old Towns', colour: '#1f4fa8', house: 200 },
  };
  const S = (name, group, price, rent) => ({ kind: 'street', name, group, price, rent });
  const SQUARES = [
    { kind: 'go', name: 'Start' },
    S('Valga', 'brown', 60, [3, 14, 40, 110, 180, 260]),
    { kind: 'card', deck: 'townhall', name: 'Town Hall' },
    S('Valka', 'brown', 60, [5, 22, 65, 180, 300, 420]),
    { kind: 'tax', name: 'Income tax', amount: 200 },
    { kind: 'harbour', name: 'Liepāja Port', price: 200 },
    S('Cēsis', 'sky', 100, [6, 32, 95, 270, 390, 520]),
    { kind: 'card', deck: 'fortune', name: 'Fortune' },
    S('Sigulda', 'sky', 100, [6, 32, 95, 270, 390, 520]),
    S('Valmiera', 'sky', 120, [8, 40, 110, 300, 430, 580]),
    { kind: 'jail', name: 'Jail / Just visiting' },
    S('Pärnu', 'pink', 140, [10, 52, 150, 430, 600, 760]),
    { kind: 'utility', name: 'Daugava Hydro', price: 150 },
    S('Jūrmala', 'pink', 140, [10, 52, 150, 430, 600, 760]),
    S('Haapsalu', 'pink', 160, [12, 62, 180, 500, 680, 880]),
    { kind: 'harbour', name: 'Klaipėda Port', price: 200 },
    S('Šiauliai', 'orange', 180, [14, 72, 200, 550, 740, 940]),
    { kind: 'card', deck: 'townhall', name: 'Town Hall' },
    S('Panevėžys', 'orange', 180, [14, 72, 200, 550, 740, 940]),
    S('Kaunas', 'orange', 200, [16, 82, 220, 600, 800, 1000]),
    { kind: 'park', name: 'Free parking' },
    S('Narva', 'red', 220, [18, 92, 250, 700, 860, 1050]),
    { kind: 'card', deck: 'fortune', name: 'Fortune' },
    S('Daugavpils', 'red', 220, [18, 92, 250, 700, 860, 1050]),
    S('Jelgava', 'red', 240, [20, 100, 300, 740, 920, 1120]),
    { kind: 'harbour', name: 'Tallinn D-terminal', price: 200 },
    S('Ventspils', 'yellow', 260, [22, 110, 330, 800, 980, 1160]),
    S('Kuressaare', 'yellow', 260, [22, 110, 330, 800, 980, 1160]),
    { kind: 'utility', name: 'Peipus Waterworks', price: 150 },
    S('Klaipėda Old Town', 'yellow', 280, [24, 120, 360, 850, 1030, 1220]),
    { kind: 'gojail', name: 'Go to jail' },
    S('Tartu', 'green', 300, [26, 130, 390, 900, 1100, 1280]),
    S('Vilnius Užupis', 'green', 300, [26, 130, 390, 900, 1100, 1280]),
    { kind: 'card', deck: 'townhall', name: 'Town Hall' },
    S('Kaunas Old Town', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
    { kind: 'harbour', name: 'Rīga Port', price: 200 },
    { kind: 'card', deck: 'fortune', name: 'Fortune' },
    S('Tallinn Old Town', 'blue', 350, [35, 175, 500, 1100, 1300, 1500]),
    { kind: 'tax', name: 'Amber luxury tax', amount: 100 },
    S('Rīga Old Town', 'blue', 400, [50, 200, 600, 1400, 1700, 2000]),
  ];
  const HARBOUR_RENT = [0, 25, 50, 100, 200];
  const UTILITY_MULT = [0, 4, 10];
  // card effects: move {to}, nearest {kind}, back {n}, jail, jailfree, cash {amount}, each {amount} (paid to every
  // other player; negative = collected from each), repairs {house, hotel}
  const CARDS = {
    fortune: [
      { text: 'Take the morning train to Start. Collect your salary.', t: 'move', to: 0 },
      { text: 'A weekend in Rīga Old Town: go there. If you pass Start, collect your salary.', t: 'move', to: 39 },
      { text: 'Business trip to Jelgava. If you pass Start, collect your salary.', t: 'move', to: 24 },
      { text: 'Visit the fair in Panevėžys. If you pass Start, collect your salary.', t: 'move', to: 18 },
      { text: 'Catch the next ferry: go to the nearest harbour. If it is owned, pay double rent.', t: 'nearest', kind: 'harbour' },
      { text: 'Freight is waiting: go to the nearest harbour. If it is owned, pay double rent.', t: 'nearest', kind: 'harbour' },
      { text: 'Inspect the nearest utility. If it is owned, pay 10 × your dice.', t: 'nearest', kind: 'utility' },
      { text: 'Your amber exports pay off: collect 50.', t: 'cash', amount: 50 },
      { text: 'A friend in the police: get out of jail free. Keep this card until needed.', t: 'jailfree' },
      { text: 'Missed your stop: go back 3 squares.', t: 'back', n: 3 },
      { text: 'Smuggling sprats? Go straight to jail. Do not pass Start, do not collect your salary.', t: 'jail' },
      { text: 'Storm damage: pay 25 for each house and 100 for each hotel.', t: 'repairs', house: 25, hotel: 100 },
      { text: 'Speeding on the Via Baltica: pay 15.', t: 'cash', amount: -15 },
      { text: 'Take a trip to Liepāja Port. If you pass Start, collect your salary.', t: 'move', to: 5 },
      { text: 'You chair the regional council: pay every player 50.', t: 'each', amount: 50 },
      { text: 'Your building loan matures: collect 150.', t: 'cash', amount: 150 },
    ],
    townhall: [
      { text: 'Start a new season: go to Start and collect your salary.', t: 'move', to: 0 },
      { text: 'The bank miscounts in your favour: collect 200.', t: 'cash', amount: 200 },
      { text: 'Sauna repairs: pay 50.', t: 'cash', amount: -50 },
      { text: 'You sell your herring stock: collect 50.', t: 'cash', amount: 50 },
      { text: 'Pardon from the mayor: get out of jail free. Keep this card until needed.', t: 'jailfree' },
      { text: 'Caught fishing without a licence: go straight to jail. Do not pass Start.', t: 'jail' },
      { text: 'Midsummer festival profits: collect 100.', t: 'cash', amount: 100 },
      { text: 'Tax office refund: collect 20.', t: 'cash', amount: 20 },
      { text: 'Name day! Collect 10 from every player.', t: 'each', amount: -10 },
      { text: 'Your pension fund pays out: collect 100.', t: 'cash', amount: 100 },
      { text: 'New engine for your boat: pay 100.', t: 'cash', amount: -100 },
      { text: 'Music school fees: pay 50.', t: 'cash', amount: -50 },
      { text: 'You advise the town planners: collect 25.', t: 'cash', amount: 25 },
      { text: 'The town paves your street: pay 40 per house and 115 per hotel.', t: 'repairs', house: 40, hotel: 115 },
      { text: 'Second prize in the song festival: collect 10.', t: 'cash', amount: 10 },
      { text: 'An aunt in Tartu leaves you 100.', t: 'cash', amount: 100 },
    ],
  };
  const PROPS = SQUARES.map((s, i) => s.price ? i : -1).filter(i => i >= 0);
  const groupSquares = g => SQUARES.map((s, i) => s.group === g ? i : -1).filter(i => i >= 0);
  const short = n => n.replace(' Old Town', ' OT').replace('Vilnius ', '');
  return { GROUPS, SQUARES, HARBOUR_RENT, UTILITY_MULT, CARDS, PROPS, groupSquares, short };
})();
if (typeof module !== 'undefined') module.exports = TycoonBoard;
