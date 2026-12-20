#!/usr/bin/env node
/* Genera calendario/locations-cache.json, la lista de puntos del Calendario, a partir del catálogo público.
 *
 *   node scripts/puntos-calendario.mjs                        con el catálogo de hoy
 *   node scripts/puntos-calendario.mjs --fichero copia.json   con una copia ya bajada
 *   … --menos                                                 acepta una lista mucho más corta que la actual
 *
 * El catálogo completo pesa más de 10 MB y muchos puntos llegan sin localidad («BBVA España», «Mango Store»).
 * Aquí se queda solo lo que usa la página, y la localidad y la calle se sacan de las coordenadas. Cada consulta
 * se guarda en puntos-localidades.json, así que la siguiente vez solo se pregunta por los puntos nuevos.
 * Fuentes: CartoCiudad (IGN-CNIG, CC BY 4.0) en España y © OpenStreetMap contributors (ODbL) en el resto. */
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const CATALOGO = 'https://brain.digitalavatar.ai/locations';
const LISTA = new URL('../calendario/locations-cache.json', import.meta.url);
const LUGARES = new URL('./puntos-localidades.json', import.meta.url);
const PANTALLAS = ['pantalla', 'escaparate', 'vending', 'mostrador']; // las mismas que isScreen() en la página

const CIRCUITOS = {
  jti_xtanco: 'Xtanco · JTI', altadis_bcn: 'Altadis · Barcelona', altadis_espana: 'Altadis · España',
  alsea_starbucks: 'Starbucks · España', alsea_mexico: 'Starbucks · México', cafebreria: 'Cafebrería',
  demo_lenovo: 'Lenovo · Demo', demo_365_bcn: '365 · Demo',
};

const llano = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const igual = (a, b) => llano(a) === llano(b);
const contiene = (a, b) => ` ${llano(a)} `.includes(` ${llano(b)} `);
const trozos = l => String(l.addr || '').split('·').map(t => t.trim()).filter(Boolean);

// ── Qué puntos entran ───────────────────────────────────────────────────────
// En Correos solo cuentan las oficinas: el catálogo trae también buzones, taquillas CityPaq, aparcamientos y almacenes.
const CORREOS_OBJETO = /^(post_box|letter_box|relay_box|post_depot|parcel_locker|parking|parking_space|bicycle_parking|shelter|atm)$/;
const CORREOS_INTERNO = /^(correos )?citypaq$|^correos express|centro de (tratamiento|clasificaci|distribuci|transporte)|oficina de clasificaci|log[ií]stica|\bcta\b|^ci3\b|^ur\b|\bud\d/i;

export function motivoFuera(l) {
  if (!l?.id || !(l.surfaces || []).some(s => PANTALLAS.includes(s.surface))) return 'sin pantallas';
  if (/^correos-/.test(l.id) && (trozos(l).some(t => CORREOS_OBJETO.test(t)) || [l.name, trozos(l)[0]].some(t => CORREOS_INTERNO.test(t)))) return 'buzones, taquillas y almacenes de Correos';
  if (l.selfReg || l.id === 'lab-gran-de-gracia-51') return 'equipos internos';
  return '';
}

export function circuito(l) {
  if (l.circuit) return CIRCUITOS[l.circuit] || l.circuitLabel?.es || l.circuitLabel || l.circuit;
  if (l.network || l.external?.brand) return l.network || l.external.brand;
  if (/desigual/i.test(l.name)) return 'Desigual';
  if (/xtanco/i.test(l.name)) return 'Xtanco';
  if (/admira/i.test(l.name)) return 'Admira';
  if (/s[uú]per/i.test(l.name)) return 'Supermercados';
  return String(l.kind || '').split('·')[0].trim() || 'Otros';
}

// ── Localidad y calle ───────────────────────────────────────────────────────
// OpenStreetMap devuelve a veces un barrio, un distrito o un nombre traducido de más. Corregido a mano el 20-dic-2026.
const CIUDADES = {
  'City of Westminster': 'Londres', 'Gran Londres': 'Londres', 'City de Londres': 'Londres', 'Mánchester': 'Manchester',
  'Thessaloniki': 'Salónica', 'Dos Puentes': 'Zweibrücken', 'Village of Garden City': 'Garden City',
  'Kadıköy': 'Estambul', 'Ataşehir': 'Estambul', 'Tepebaşı': 'Eskişehir', 'Yrshek': 'Tirana', 'Residentiel': 'Kinsasa', 'Basoko': 'Kinsasa',
  'Başakşehir': 'Estambul', 'Beyoğlu': 'Estambul', 'Şişli': 'Estambul', 'Gaziemir': 'Esmirna', 'Karşıyaka': 'Esmirna', 'Canik': 'Samsun', 'Şehitkamil': 'Gaziantep',
  'Səbail rayonu': 'Bakú', 'Perímetro Urbano Barranquilla': 'Barranquilla', 'Kota Bandung': 'Bandung', 'Chūō': 'Tokio', 'Lion': 'Lyon', 'Corinth': 'Corinto', 'Heraklion': 'Heraclión',
  'Basingstoke and Deane': 'Basingstoke', 'Viana do Castelo (Santa Maria Maior e Monserrate) e Meadela': 'Viana do Castelo', 'Flora': 'Paramaribo', 'Dar Al Fatwa': 'Beirut', 'Bogotá ciudad': 'Bogotá', 'Área Metropolitana de San José': 'San José',
  'Отрадное': 'Otrádnoye', 'Хмельницький': 'Jmelnitski', 'Бараўлянскі сельскі Савет': 'Borovliany', 'النحلي': 'Ennahli',
  'Naucalpan': 'Naucalpan de Juárez', 'Santiago de Querétaro': 'Querétaro',
};
const CIUDAD_DE = {'mango-213': 'Piacenza', 'mango-836': 'Heredia'};
export function ciudadLimpia(ciudad, id) {
  const c = String(ciudad).replaceAll('"', "'").replace(/^(Municipal(ity| Unit) of|Grad) | Municipal (Unit|Corporation)$| \(Stadt\)$|, (Edomex|Jalisco)$/g, '').trim();
  return CIUDAD_DE[id] || CIUDADES[c] || c.charAt(0).toUpperCase() + c.slice(1);
}

const MENORES = new Set('de del la las el los lo y i e en a al dels les d l'.split(' '));
export function titulo(texto) {
  return String(texto || '').replaceAll('"', "'").split(' / ')[0].trim().toLowerCase()
    .replace(/[\p{L}\p{N}]+/gu, (p, i, todo) => /^[ivx]{2,}$/.test(p) || p.length === 1 && i + 1 === todo.length ? p.toUpperCase()
      : i && MENORES.has(p) || /^[dls]$/.test(p) && todo[i + p.length] === "'" ? p : p[0].toUpperCase() + p.slice(1));
}

const DETRAS = /^(KALEA|ETORBIDEA|HIRIBIDE|ZEARKALETA|KARRIKA|IBILBIDE|ZUMARDI|ENPARANTZA|ERREPIDE|AUZO)$/; // en euskera el tipo de vía va detrás
function calleEspana(d) {
  if (!d.address || metros(d) > 150) return '';
  const via = String(d.tip_via || '').split(/[,/]/)[0].trim();
  const nombre = d.address.split(' / ')[0].replace(/[\s,(]+(de|del|de la|de las|de los|la|las|el|los|l["'])$/i, ''); // llega cortado: «GRAN CAPITAN (DEL»
  const calle = DETRAS.test(via) ? `${titulo(nombre)} ${via.toLowerCase()}` : titulo(`${via} ${nombre}`);
  return d.portalNumber && d.portalNumber < 9990 && !d.noNumber ? `${calle} ${d.portalNumber}` : calle; // 9997 y 9998 son «sin número»
}
function metros({lat, lng, desde: [x, y]}) {
  const r = Math.PI / 180;
  return 6371000 * Math.hypot((lng - x) * r * Math.cos(y * r), (lat - y) * r);
}

export function lugarEspana(d, desde) {
  return d?.muni ? [d.muni, calleEspana({...d, desde})] : null;
}
export function lugarMundo(a) {
  const ciudad = a && (a.city || a.town || a.village || a.municipality || a.hamlet || a.county || a.state);
  if (!ciudad) return null;
  const via = [a.road, a.pedestrian, a.square].find(v => /\p{L}/u.test(v || ''));
  return [ciudad, via ? [via, a.house_number].filter(Boolean).join(' ') : '', ...(a.country_code === 'es' ? [] : [a.country])];
}

// México trae la ciudad en el nombre o en su campo; no hace falta preguntar.
const deMexico = l => /^(banorte|liverpool|palacio|alsea)-(mx-)?\d|^alsea-mx-/.test(l.id) && !/^alsea-sbux/.test(l.id);
function lugarMexico(l) {
  const [, ciudad] = /^(?:Banorte|Liverpool) (.+?) · /.exec(l.name) || [];
  return [l.city || ciudad || trozos(l)[0] || 'Sin localidad', '', 'México'];
}

const enEspana = ([x, y]) => (x >= -9.4 && x <= 4.4 && y >= 35.8 && y <= 43.9) || (x >= -18.3 && x <= -13.3 && y >= 27.5 && y <= 29.5);
const espera = ms => new Promise(hecho => setTimeout(hecho, ms));
async function pide(url) {
  for (let intento = 1; ; intento++) {
    try {
      const r = await fetch(url, {headers: {'User-Agent': 'puntos-calendario/1.0'}, signal: AbortSignal.timeout(25000)});
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      const texto = await r.text();
      return texto.trim() ? JSON.parse(texto) : null;
    } catch (e) {
      if (intento === 3) throw e;
      await espera(2000 * intento);
    }
  }
}
async function buscaLugar([x, y]) {
  if (enEspana([x, y])) {
    const lugar = lugarEspana(await pide(`https://www.cartociudad.es/geocoder/api/geocoder/reverseGeocode?lon=${x}&lat=${y}`), [x, y]);
    if (lugar) return lugar;
  }
  await espera(1100); // OpenStreetMap pide como mucho una consulta por segundo
  return lugarMundo((await pide(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=es,en&lat=${y}&lon=${x}`))?.address);
}

// ── Nombre ──────────────────────────────────────────────────────────────────
// Muchos puntos importados solo llevan la marca. Se limpia lo que sobra y, si el nombre se repite en la misma
// localidad, se añade la calle; si aun así se repite, el número de referencia del catálogo.
const MARCAS = /^(Correos|BBVA|Mango|Decathlon|Banorte|Liverpool)\b/;
export function nombreBase(l, ciudad) {
  const nombre = l.name.replace(/\s+/g, ' ').trim(), marca = MARCAS.exec(nombre)?.[1];
  if (!marca) return nombre;
  const sobra = marca === 'Correos' ? /^((oficina|correus|correos|de)( |$))+| de$/gi : /^España$/; // «Correos Oficina de de Brión»
  const resto = nombre.slice(marca.length).replace(/^[ ·]+/, '').replace(sobra, '');
  if (!resto) return marca;
  if (igual(resto, ciudad) || ciudad.split('/').some(c => igual(resto, c)) || (marca === 'Mango' || marca === 'Decathlon') && trozos(l).some(t => igual(resto, t))) return marca;
  const [cabeza, ...cola] = resto.split(' · ');
  if (igual(cabeza, ciudad) && cola.length) return `${marca} · ${cola.join(' · ')}`;
  return marca === 'Correos' ? `${marca} ${resto}` : nombre;
}
const VIA = /^(calle|c\/|av|avda|avenida|avinguda|carrer|c[.]|plaza|plaça|praza|pza|paseo|passeig|paseig|r[uú]a|ronda|rambla|glorieta|traves[ií]a|camino|cam[ií]|carretera|ctra|gran v[ií]a|parque|alameda|cuesta|urbanizaci[oó]n)\b/i;
function calleDelCatalogo(l, ciudad) {
  const partes = trozos(l);
  if (/^(elcorteingles|caixabank|multiopticas)-/.test(l.id)) return /^\d+\w?$/.test(partes[1]) ? `${partes[2]} ${partes[1]}` : ''; // «CaixaBank · 135 · Carrer de Pau Claris · …»
  if (!/^(correos|bbva|mango|decathlon|jti-xtanco)-/.test(l.id)) return '';
  const calle = partes.find(t => VIA.test(t) && !igual(t, ciudad))
    || partes.find(t => /\d/.test(t) && /\p{L}{3}/u.test(t) && !/^\d{4,}|oficina|correos|sucursal/i.test(t)) || '';
  const sobra = ciudad.split('/').find(c => calle.toLowerCase().endsWith(` ${c.toLowerCase()}`)); // «Avenida de Monelos 107 A Coruña»
  return sobra ? calle.slice(0, -sobra.length).replace(/[\s,]+$/, '') : calle;
}
function conCalle({name, calle}) {
  if (!calle || contiene(name, calle)) return name;
  const [, via, numero] = /^(.+?) (\d+)$/.exec(calle) || [];
  return via && contiene(name, via) ? `${name}, ${numero}` : `${name} · ${calle}`;
}

export function generar(catalogo, lugares) {
  const puntos = [], fuera = {};
  for (const l of catalogo.locations) {
    const motivo = motivoFuera(l);
    if (motivo) { fuera[motivo] = (fuera[motivo] || 0) + 1; continue; }
    const [bruta, calle, pais = ''] = deMexico(l) ? lugarMexico(l) : lugares[l.id]?.slice(1) || [l.city || 'Sin localidad', ''];
    const city = ciudadLimpia(bruta, l.id);
    puntos.push({l, city, pais, calle: calleDelCatalogo(l, city) || calle, circuit: circuito(l), name: nombreBase(l, city)});
  }
  // Guadalajara, León, Mérida… están en más de un país: fuera de España se dice cuál.
  const paises = new Map();
  for (const p of puntos) paises.set(p.city, (paises.get(p.city) || new Set()).add(p.pais));
  for (const p of puntos) if (p.pais && paises.get(p.city).size > 1) p.city += ` (${p.pais.replace(' de América', '')})`;
  const distingue = cambia => {
    const veces = new Map(), clave = p => [p.circuit, p.city, llano(p.name)].join('|');
    for (const p of puntos) veces.set(clave(p), (veces.get(clave(p)) || 0) + 1);
    const repetidos = puntos.filter(p => veces.get(clave(p)) > 1);
    for (const p of repetidos) p.name = cambia(p);
  };
  distingue(conCalle);
  distingue(p => `${p.name} (ref. ${/\d+/.exec(p.l.id)?.[0] || p.l.id})`);
  const orden = new Intl.Collator('es', {numeric: true, sensitivity: 'base'}).compare;
  puntos.sort((a, b) => orden(a.circuit, b.circuit) || orden(a.city, b.city) || orden(a.name, b.name) || orden(a.l.id, b.l.id));
  const locations = puntos.map(({l, city, circuit, name}) => ({id: l.id, name, city, circuit,
    surfaces: l.surfaces.filter(s => PANTALLAS.includes(s.surface)).map(s => ({name: s.name, surface: s.surface}))}));
  return {locations, fuera};
}

const lineas = filas => filas.join(',\n');
async function main() {
  const i = process.argv.indexOf('--fichero');
  const catalogo = i > 0 ? JSON.parse(readFileSync(process.argv[i + 1], 'utf8')) : await pide(CATALOGO);
  if (!(catalogo?.locations?.length > 1000)) throw new Error('El catálogo ha llegado vacío o incompleto: no se toca la lista.');

  const lugares = existsSync(LUGARES) ? JSON.parse(readFileSync(LUGARES, 'utf8')) : {};
  const guarda = () => writeFileSync(LUGARES, `{\n${lineas(Object.keys(lugares).sort().map(id => `${JSON.stringify(id)}: ${JSON.stringify(lugares[id])}`))}\n}\n`);
  const faltan = catalogo.locations.filter(l => !motivoFuera(l) && !deMexico(l) && lugares[l.id]?.[0] !== l.coords.join());
  if (faltan.length) console.log(`${faltan.length} puntos nuevos o movidos: busco su localidad…`);
  let hechos = 0;
  try {
    for (const l of faltan) {
      const lugar = await buscaLugar(l.coords);
      if (lugar) lugares[l.id] = [l.coords.join(), ...lugar];
      else console.warn(`  sin localidad: ${l.id} (${l.coords.join()})`);
      if (++hechos % 100 === 0) console.log(`  ${hechos}/${faltan.length}`);
    }
  } finally { if (hechos) guarda(); } // si la red cae a mitad, lo consultado no se pierde

  const {locations, fuera} = generar(catalogo, lugares);
  const antes = existsSync(LISTA) ? JSON.parse(readFileSync(LISTA, 'utf8')).locations.length : 0;
  if (locations.length < antes * 0.9 && !process.argv.includes('--menos')) throw new Error(`Saldrían ${locations.length} puntos y ahora hay ${antes}. Si es correcto, repite con --menos.`);
  const dentro = new Set(locations.map(l => l.id)); // un punto que se retira o pasa a privado tampoco se queda aquí
  for (const id of Object.keys(lugares)) if (!dentro.has(id)) delete lugares[id];
  guarda();
  const cabecera = {updatedAt: catalogo.updatedAt, source: 'kv', fuentes: 'CartoCiudad (IGN-CNIG, CC BY 4.0) · © OpenStreetMap contributors (ODbL)'};
  writeFileSync(LISTA, `${JSON.stringify(cabecera).slice(0, -1)},"locations":[\n${lineas(locations.map(l => JSON.stringify(l)))}\n]}\n`);
  console.log(`✓ ${locations.length} puntos · catálogo del ${new Date(catalogo.updatedAt * 1000).toISOString().slice(0, 10)}`);
  for (const [motivo, n] of Object.entries(fuera)) console.log(`  fuera: ${n} · ${motivo}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
