// Checks the calculation rules without a browser:  node tests/rules.test.js
// It reads Part 1 (catalog and rules) straight out of index.html.
const fs = require('fs'), vm = require('vm'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf("'use strict';"), mark = html.indexOf('Part 2 of 2'), end = html.lastIndexOf('/*', mark);
if (start < 0 || mark < 0) { console.error('Could not find the rules inside index.html'); process.exit(1); }
vm.runInThisContext(html.slice(start, end) + '\n;globalThis.PB={buildCatalog,parseLocal,loadCalc,derive,estimateOffline,pointsOf,findItemByName,TEMPLATES,items:()=>ITEMS,item:()=>ITEM};');
const PB = globalThis.PB; PB.buildCatalog([]);
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };

// The handwritten list this app started from.
const note = ['Sheet = 8+2 = x24', 'Sheet = 6+2 = x10', 'Sheet = 2+2 = x26', 'sheet = 2+1 = x15', 'Sheet: Two gang = x4', 'Sheet = Four gang = x10', 'Sheet: 4+2 = x5',
  'Light plug = x34', 'Power plug = x4', 'Two way switch = x15', 'AC Switch = x17', 'Small ticki = x15', 'Holder = x36', 'Sealing light = x145', 'Dimer = x55', 'Bed light = x8',
  'Sealing rose = x15', 'Single Breaker = x55', 'Earth breaker foor Pole = x3', 'Bell = 2', 'Bell push = 1', 'Inter com = 1', 'Breaker kungi = x60', 'Screw = 2½ 1 box', 'Screw = 1 inch, 1 box'].join('\n');
const want = { s82: 24, s62: 10, s22: 26, s21: 15, s2g: 4, s4g: 10, s42: 5, lplug: 34, pplug: 4, sw2w: 15, swac: 17, tikkiS: 15, holder: 36, clight: 145, dimmer: 55, bedlight: 8,
  crose: 15, brsp: 55, elcb4: 3, bell: 2, bellpush: 1, intercom: 1, kangi: 60, scr25: 1, scr1: 1 };
const got = Object.fromEntries(PB.parseLocal(note).items.map(i => [i.id, i.qty]));
ok(JSON.stringify(Object.keys(want).sort().map(k => [k, got[k]])) === JSON.stringify(Object.keys(want).sort().map(k => [k, want[k]])) && Object.keys(got).length === 25, 'pasted handwritten list is read correctly (25 lines)');

const lc = PB.loadCalc(want, { demand: 60 });
ok(Math.abs(lc.connected - 56.036) < 1e-6, 'connected load 56.036 kW');
ok(lc.phase === 'three' && lc.breaker === 80 && lc.cable.id === 'mc25', 'three phase, 80 A main, 25 mm² cable');
const d = Object.fromEntries(PB.derive(want, { floors: 3, type: 'new', phase: lc.phase, breaker: lc.breaker, cableId: lc.cable.id }).map(x => [x.id, x.qty]));
ok(d.bx_s82 === 24 && d.fanbox === 15 && d.fanhook === 15, 'one box per sheet, one fan box and hook per fan');
ok(d.brsp === 57 && d.kangi === 65 && d.dbbox === 3 && d.elcb4 === 3 && d.brtp === 1, 'breakers, kangi, DB and earth breakers');
ok(PB.pointsOf(want) === 262, '262 points for labour');

const e = PB.estimateOffline({ area: 3400, floors: 2, beds: 5, baths: 5, kitchens: 2, lounges: 2, drawing: 1, dining: 1, acs: '', geysers: 2, pumps: 1, grade: 'std', phase: 'auto', meterDist: 15, ups: true }, { demand: 60, type: 'new' });
ok(e.rooms.length === 23 && e.total.swac === 8 && e.total.swgey === 2 && e.total.chover === 1, '10 marla quick estimate: 23 rooms, 8 AC points, 2 geysers, UPS changeover');
ok(e.load.phase === 'three' && e.load.breaker === 50, '10 marla: three phase, 50 A main');
ok(PB.estimateOffline({ area: '', floors: 1 }, {}) === null, 'no inputs gives no estimate');
for (const k in PB.TEMPLATES) for (const id in PB.TEMPLATES[k].items) if (!PB.item()[id]) ok(false, 'template ' + k + ' uses unknown item ' + id);
// Nothing that draws power: no main breaker, and no "above 100 A" warning.
const zero = PB.loadCalc({ bell: 2, tvpt: 3, brsp: 10 }, { demand: 60 });
ok(zero.demand === 0 && zero.breaker === 0 && zero.cable.id === '' && !/100 A/.test(zero.cable.label), 'no power load gives no breaker and no oversize warning');
const huge = PB.loadCalc({ pplug: 200 }, { demand: 100, phasePref: 'single' });
ok(huge.breaker === 0 && /above 100 A/.test(huge.cable.label), 'a load above 200 A still says to have it sized by an engineer');

// Names that GPT sends back without a catalog id map to the catalog item, not to a new item with no watts.
ok(PB.findItemByName('Ceiling light') && PB.findItemByName('Ceiling light').id === 'clight', 'GPT name "Ceiling light" maps to the catalog');
ok(PB.findItemByName('ceiling rose') && PB.findItemByName('ceiling rose').id === 'crose', 'GPT name "ceiling rose" maps to the catalog');
ok(PB.findItemByName('PVC pipe 3/4 inch') && PB.findItemByName('PVC pipe 3/4 inch').id === 'pipe34', 'GPT name "PVC pipe 3/4 inch" maps to the catalog');
ok(PB.findItemByName('Solar inverter 6 kW') === null, 'a new kind of item stays new');

const ids = PB.items().map(i => i.id); ok(new Set(ids).size === ids.length, 'catalog ids are unique (' + ids.length + ' items)');
console.log(fail ? fail + ' FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
