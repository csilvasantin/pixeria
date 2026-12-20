/* La lista de puntos del Calendario se genera con scripts/puntos-calendario.mjs a partir del catálogo público. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ciudadLimpia, circuito, generar, lugarEspana, lugarMundo, motivoFuera, nombreBase, titulo} from '../scripts/puntos-calendario.mjs';

const leer = ruta => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
const {locations: lista, updatedAt} = JSON.parse(leer('calendario/locations-cache.json'));
const pantalla = [{name: 'LED', surface: 'pantalla', desc: 'no se usa'}];

test('cada punto de la lista tiene lo que pide la página y se distingue de los demás', () => {
  assert.ok(lista.length > 5000 && updatedAt > 1.79e9);
  assert.equal(new Set(lista.map(l => l.id)).size, lista.length);
  for (const l of lista) {
    assert.deepEqual(Object.keys(l), ['id', 'name', 'city', 'circuit', 'surfaces'], l.id);
    assert.ok(l.name && l.city && l.circuit && l.surfaces.length, l.id);
    assert.ok(l.surfaces.every(s => s.name && ['pantalla', 'escaparate', 'vending', 'mostrador'].includes(s.surface)), l.id);
  }
  const etiquetas = lista.map(l => [l.circuit, l.city, l.name].join('|'));
  assert.deepEqual(etiquetas.filter((e, i) => etiquetas.indexOf(e) !== i), []);
  assert.deepEqual(lista.find(l => l.id === 'xtanco').surfaces.map(s => s.name), ['LED Frontal', 'LED Vertical', 'Escaparate exterior', 'Mostrador panel', 'Vending / cigarreras'], 'el punto que se abre por defecto');
});

test('cada localidad se escribe de una sola forma', () => {
  const formas = new Map(), llana = c => c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const {city} of lista) formas.set(llana(city), (formas.get(llana(city)) || new Set()).add(city));
  assert.deepEqual([...formas.values()].filter(f => f.size > 1).map(f => [...f]), []);
  assert.deepEqual([...new Set(lista.map(l => l.city))].filter(c => /Sin localidad|undefined|Municipal|Edomex|["\d]|^\p{Ll}/u.test(c)), []);
  assert.equal(ciudadLimpia('Municipality of Glyfada'), 'Glyfada');
  assert.equal(ciudadLimpia('la Vila Joiosa/Villajoyosa'), 'La Vila Joiosa/Villajoyosa');
  assert.equal(ciudadLimpia('Naucalpan, Edomex'), 'Naucalpan de Juárez');
});

test('fuera los buzones, los equipos internos y los puntos sin pantallas', () => {
  const correos = (addr, name = 'Correos Madrid') => motivoFuera({id: 'correos-1', name, addr, surfaces: pantalla});
  for (const addr of ['Correos · post_box', 'Correos · Calle Alfa 10 · post_depot', 'Correos · letter_box', 'CTA Correos · Luzurio kalea 3', 'Centro de Clasificación Postal · Calle Trespaderne', 'UR 1 (Renfe) · Madrid'])
    assert.equal(correos(addr), 'buzones, taquillas y almacenes de Correos', addr);
  assert.equal(correos('Correos · Calle Mayor 1', 'Correos CityPaq'), 'buzones, taquillas y almacenes de Correos');
  for (const addr of ['Correos · post_office', 'Oficina de Correos y Citypaq · Correos · post_office', 'Oficina de Correos · Calle Urbión 3 · Soria']) assert.equal(correos(addr), '', addr);
  assert.equal(motivoFuera({id: 'iphone', selfReg: true, surfaces: pantalla}), 'equipos internos');
  assert.equal(motivoFuera({id: 'lab-gran-de-gracia-51', surfaces: pantalla}), 'equipos internos');
  assert.equal(motivoFuera({id: 'x', surfaces: [{name: 'Hilo', surface: 'audio'}]}), 'sin pantallas');
});

test('los circuitos se leen con su nombre, no con su código', () => {
  assert.equal(circuito({circuit: 'alsea_starbucks', external: {brand: 'Starbucks'}}), 'Starbucks · España');
  assert.equal(circuito({circuit: 'nuevo', circuitLabel: {es: 'Circuito nuevo'}}), 'Circuito nuevo');
  assert.equal(circuito({name: 'Admira Prensa', kind: 'Quiosco · Retail'}), 'Admira');
  assert.equal(circuito({name: 'Kiosko', kind: 'Quiosco · Retail'}), 'Quiosco');
  assert.deepEqual(lista.map(l => l.circuit).filter(c => /_/.test(c)), []);
});

test('la localidad y la calle salen de las coordenadas', () => {
  const portal = {muni: 'L"Hospitalet de Llobregat', tip_via: 'CALLE', address: 'D"EN PASCUAL I GENÍS / PASCUAL Y GENIS', portalNumber: 20, lat: 41.36, lng: 2.1};
  assert.deepEqual(lugarEspana(portal, [2.1, 41.36]), ['L"Hospitalet de Llobregat', "Calle d'en Pascual i Genís 20"]);
  assert.deepEqual(lugarEspana(portal, [2.11, 41.36]), ['L"Hospitalet de Llobregat', ''], 'a más de 150 m la calle no sirve');
  assert.deepEqual(lugarEspana({...portal, muni: 'Bilbao', tip_via: 'KALEA', address: 'ERCILLA', noNumber: true}, [2.1, 41.36]), ['Bilbao', 'Ercilla kalea']);
  assert.deepEqual(lugarEspana({...portal, address: 'GRAN CAPITAN (DEL', portalNumber: 9998}, [2.1, 41.36])[1], 'Calle Gran Capitan', 'ni el resto cortado ni el «sin número»');
  assert.equal(lugarEspana({muni: null}, [0, 0]), null);
  assert.deepEqual(lugarMundo({town: 'Arese', road: 'Viale Alfa Romeo', house_number: '11', country: 'Italia', country_code: 'it'}), ['Arese', 'Viale Alfa Romeo 11', 'Italia']);
  assert.deepEqual(lugarMundo({city: 'Melilla', road: '-9999_53227', country: 'España', country_code: 'es'}), ['Melilla', '']);
  assert.equal(titulo('JUAN CARLOS I'), 'Juan Carlos I');
  assert.equal(titulo('ALFONSO XIII'), 'Alfonso XIII');
  assert.equal(ciudadLimpia('L"Hospitalet de Llobregat'), "L'Hospitalet de Llobregat");
});

test('un nombre repetido lleva la calle y, si no basta, la referencia', () => {
  const punto = (id, addr = 'España', name = 'BBVA España') => ({id, name, addr, external: {brand: 'BBVA'}, surfaces: pantalla, coords: [0, 0]});
  const lugares = {'bbva-0001-a': ['', 'Madrid', 'Calle Mayor 1'], 'bbva-0002-a': ['', 'Madrid', 'Calle Mayor 2'], 'bbva-0003-a': ['', 'Madrid', 'Calle Mayor 2'], 'bbva-0004-a': ['', 'Soria', 'Calle Real 4']};
  const {locations} = generar({locations: Object.keys(lugares).map(id => punto(id))}, lugares);
  assert.deepEqual(locations.map(l => `${l.name} · ${l.city}`), ['BBVA · Calle Mayor 1 · Madrid', 'BBVA · Calle Mayor 2 (ref. 0002) · Madrid', 'BBVA · Calle Mayor 2 (ref. 0003) · Madrid', 'BBVA · Soria']);
  assert.deepEqual(locations[0].surfaces, [{name: 'LED', surface: 'pantalla'}]);
  assert.equal(nombreBase({name: 'Correos Oficina de', addr: ''}, 'Soria'), 'Correos');
  assert.equal(nombreBase({name: 'Mango · Zürich', addr: 'Bahnhofstrasse 82 · Zürich · CH'}, 'Zúrich'), 'Mango');
  assert.equal(nombreBase({name: 'BBVA Plaza de las Cortes', addr: ''}, 'Madrid'), 'BBVA Plaza de las Cortes');
});

test('la lista conserva los nombres de las pantallas, usa la calle del catálogo y distingue países', () => {
  const p = (id, name, addr, mas) => ({id, name, addr, coords: [0, 0], external: {brand: 'La Caixa'}, surfaces: pantalla, ...mas});
  const {locations, fuera} = generar({locations: [
    p('mango-2', 'Mango', 'Mango Store'), p('mango-1', 'Mango · Αθήνα', 'Σταδίου 63 · Αθήνα'), p('mango-3', 'Mango', 'Mango Store'),
    p('correos-4', 'Correos Oficina', 'Correos · Plaza de Cervantes'), p('correos-5', 'Correos Oficina de', 'Correos · post_office'), p('correos-6', 'Correos', 'Correos · post_depot'),
    p('caixabank-0007-a', 'CaixaBank Carrer Gran', 'Caixabank · 135 · Carrer Gran · Barcelona'), p('caixabank-0008-a', 'CaixaBank Carrer Gran', 'Caixabank · Carrer Gran · Barcelona'),
    p('palacio-009-leon', 'El Palacio de Hierro León', 'León · México'), p('alsea-sbux-010', 'Starbucks', 'Calle Ancha · León', {circuit: 'alsea_starbucks',
      surfaces: [{name: 'Tótem exterior', surface: 'escaparate', impr: 3}, {name: 'Hilo', surface: 'audio'}]}),
  ]}, {'mango-1': ['', 'Atenas', 'Σταδίου 63', 'Grecia'], 'mango-2': ['', 'Atenas', 'Ερμού 5', 'Grecia'], 'mango-3': ['', 'Atenas', '', 'Grecia'], 'correos-4': ['', 'Ávila', 'Calle Otra 3'], 'correos-5': ['', 'Ávila', 'Calle Real 1'],
    'caixabank-0007-a': ['', 'Barcelona', 'Calle Otra 2'], 'caixabank-0008-a': ['', 'Barcelona', ''], 'alsea-sbux-010': ['', 'León', 'Calle Ancha 1']});
  assert.deepEqual(locations.map(l => `${l.id}: ${l.circuit} | ${l.city} | ${l.name}`), [
    'mango-3: La Caixa | Atenas | Mango', 'mango-2: La Caixa | Atenas | Mango · Ερμού 5', 'mango-1: La Caixa | Atenas | Mango · Σταδίου 63',
    'correos-5: La Caixa | Ávila | Correos · Calle Real 1', 'correos-4: La Caixa | Ávila | Correos · Plaza de Cervantes',
    'caixabank-0008-a: La Caixa | Barcelona | CaixaBank Carrer Gran', 'caixabank-0007-a: La Caixa | Barcelona | CaixaBank Carrer Gran, 135',
    'palacio-009-leon: La Caixa | León (México) | El Palacio de Hierro León',
    'alsea-sbux-010: Starbucks · España | León | Starbucks']);
  assert.deepEqual(locations.find(l => l.id === 'alsea-sbux-010').surfaces, [{name: 'Tótem exterior', surface: 'escaparate'}]);
  assert.deepEqual(fuera, {'buzones, taquillas y almacenes de Correos': 1});
});

test('un catálogo a medias no pisa la lista, y lo que se retira no queda guardado', () => {
  const copia = mkdtempSync(join(tmpdir(), 'puntos-')), dato = ruta => JSON.parse(readFileSync(join(copia, ruta), 'utf8'));
  try {
    for (const carpeta of ['scripts', 'calendario']) mkdirSync(join(copia, carpeta));
    cpSync(new URL('../scripts/puntos-calendario.mjs', import.meta.url), join(copia, 'scripts/puntos-calendario.mjs'));
    const punto = n => ({id: `bbva-${n}`, name: 'BBVA España', addr: 'España', coords: [0, 0], external: {brand: 'BBVA'}, surfaces: pantalla});
    const todos = Array.from({length: 1500}, (_, n) => punto(n));
    const corre = (locations, ...mas) => {
      writeFileSync(join(copia, 'catalogo.json'), JSON.stringify({updatedAt: 1797163066, locations}));
      return spawnSync(process.execPath, ['scripts/puntos-calendario.mjs', '--fichero', 'catalogo.json', ...mas], {cwd: copia, encoding: 'utf8'}).status;
    };
    writeFileSync(join(copia, 'scripts/puntos-localidades.json'), JSON.stringify(Object.fromEntries(todos.map(l => [l.id, ['0,0', 'Soria', 'Calle Real 1']]))));
    assert.equal(corre(todos), 0);
    assert.equal(corre(todos.slice(0, 900)), 1, 'catálogo incompleto');
    assert.equal(corre(todos.slice(0, 1100)), 1, 'lista mucho más corta');
    assert.equal(dato('calendario/locations-cache.json').locations.length, 1500);
    assert.equal(corre(todos.slice(0, 1100), '--menos'), 0);
    assert.equal(dato('calendario/locations-cache.json').locations.length, 1100);
    assert.equal(Object.keys(dato('scripts/puntos-localidades.json')).length, 1100);
  } finally { rmSync(copia, {recursive: true, force: true}); }
});

test('el resumen de la página escribe los nombres como texto', () => {
  const pagina = leer('calendario/index.html'), resumen = pagina.slice(pagina.indexOf('function updateSummary('), pagina.indexOf('function campaignUrl('));
  assert.doesNotMatch(resumen, /innerHTML\s*=[^;]*(state|cityOf|circuitOf)/);
});

test('los filtros cuentan los puntos de una pasada', () => {
  const pagina = leer('calendario/index.html');
  const contar = new Function(`${pagina.slice(pagina.indexOf('function countBy('), pagina.indexOf('function filteredStores('))}; return countBy;`)();
  assert.deepEqual([...contar([{c: 'a'}, {c: 'b'}, {c: 'a'}], s => s.c)], [['a', 2], ['b', 1]]);
});
