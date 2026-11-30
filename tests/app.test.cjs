// Tests de la app entera en un Chromium real: se le preparan datos en el
// almacenamiento, se abre la página y se lee lo que enseña.
//   node --test
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

function cargarPlaywright() {
  try { return require("playwright"); }
  catch (e) {
    const g = require("node:child_process").execSync("npm root -g").toString().trim();
    return require(path.join(g, "playwright"));
  }
}
const { chromium } = cargarPlaywright();

const RAIZ = path.join(__dirname, "..");
// La última versión de novedades y las de cada una, leídas de la app: así los
// tests no se rompen cada vez que se añade una novedad
const HTML = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
const NOVEDADES = HTML.match(/const NOVEDADES="([^"]+)"/)[1];
const VERSIONES_NOV = [...HTML.matchAll(/<li data-v="([^"]+)"/g)].map(m => m[1]);
const KEY = "incentivos:v1";
const fmt = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" });
// El € va con un espacio duro: se normaliza para poder comparar con texto escrito
const blanco = t => t.replace(/[\u00a0\u202f]/g, " ");
const EUR = { format: v => blanco(fmt.format(v)) };

let server, base, browser;
before(async () => {
  server = http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const tipo = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png" };
    res.writeHead(200, { "content-type": tipo[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port + "/";
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

// Abre la app con este estado guardado y el reloj en esta fecha
async function abrir(estado, fecha = "2026-10-15T12:00:00", opciones = {}) {
  const { novedades, init, ...ctxOpts } = opciones;
  const ctx = await browser.newContext(Object.assign({ reducedMotion: "reduce", locale: "es-ES" }, ctxOpts));
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", e => errores.push(e.message));
  await page.clock.setFixedTime(new Date(fecha));
  // El aviso de novedades sale una vez y taparía los demás tests: se da por visto
  if (!novedades) await page.addInitScript(() => { try { localStorage.setItem("incentivos:novedades", "9999-99"); } catch (e) {} });
  // Para simular el navegador antes de que cargue la app (la app instalada, por ejemplo)
  if (init) await page.addInitScript(init);
  if (estado !== undefined) {
    await page.addInitScript(([k, v]) => {
      // Solo la primera vez: al recargar debe quedar lo que guardó la app
      if (!sessionStorage.getItem("pre")) { localStorage.setItem(k, v); sessionStorage.setItem("pre", "1"); }
    }, [KEY, JSON.stringify(estado)]);
  }
  await page.goto(base);
  await page.waitForSelector("#totalIncentivo");
  page.errores = errores;
  page.ctx = ctx;
  return page;
}
const texto = async (page, sel) => blanco(await page.locator(sel).innerText());
const guardado = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
async function cerrar(page) {
  assert.deepEqual(page.errores, [], "errores de JavaScript en la página");
  await page.ctx.close();
}

// Un mes con las cifras escritas a mano: facturación, score y CARE/seguros
// sobre 100 unidades centrales, para poder poner cualquier porcentaje entero
function mesAMano(mk, fact, score, care, seg, nAt = 100, extra = {}) {
  return Object.assign({
    ventas: [],
    overrides: { [mk]: { fact, factBase: 0, score, scoreBase: 0, nCare: care, nCareBase: 0, nSeg: seg, nSegBase: 0, nAt, nAtBase: 0 } }
  }, extra);
}

// La fórmula del PDF, escrita aparte de la app para comprobarla
const PDF = {
  fact: [[20000, 0], [40000, 0.1], [55000, 0.15], [65000, 0.175], [80000, 0.2], [100000, 0.22], [Infinity, 0.25]],
  score: [[100, 1], [200, 1.5], [350, 2], [500, 2.25], [650, 2.5], [800, 2.75], [Infinity, 3]],
  care: [[0, 0.25], [35, 0.75], [40, 1], [45, 1.25]],
  seg: [[0, 0.25], [30, 0.75], [32, 1], [38, 1.25]]
};
const trunc = x => Math.floor(Math.round(x * 1e6) / 1e4) / 100;
const hasta = (t, v) => t.find(([h]) => v <= h)[1];
const desde = (t, p) => t.filter(([d]) => p >= d).pop()[1];
function incentivoPDF(fact, score, pc, ps) {
  const p1 = trunc(fact * hasta(PDF.fact, fact) / 100);
  const p2 = trunc(p1 * hasta(PDF.score, score));
  return trunc(p2 * desde(PDF.care, pc) * desde(PDF.seg, ps));
}

/* ===== Los ejemplos del PDF ===== */

test("ejemplo 1 del PDF: 48.000 €, 346 de score, 48 % CARE y 45 % seguros = 225 €", async () => {
  const p = await abrir(mesAMano("2026-10", 48000, 346, 48, 45));
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €");
  const chain = await texto(p, "#chain");
  assert.match(chain, /72,00/);
  assert.match(chain, /\b2\b/);
  assert.match(chain, /1,25[\s\S]*1,25/);
  await cerrar(p);
});

test("ejemplo 2 del PDF: 71.000 €, 510 de score = 554,68 € (trunca, no redondea)", async () => {
  const p = await abrir(mesAMano("2026-10", 71000, 510, 48, 45));
  assert.equal(await texto(p, "#totalIncentivo"), "554,68 €");
  await cerrar(p);
});

test("los 7 tramos de facturación, justo en cada corte", async () => {
  const p = await abrir(undefined);
  for (const f of [0, 20000, 20001, 40000, 40001, 55000, 55001, 65000, 65001, 80000, 80001, 100000, 100001, 250000]) {
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(mesAMano("2026-10", f, 50, 50, 50))]);
    await p.reload();
    assert.equal(await texto(p, "#totalIncentivo"), EUR.format(incentivoPDF(f, 50, 50, 50)), "facturación " + f);
  }
  await cerrar(p);
});

test("los 7 tramos de score, justo en cada corte", async () => {
  const p = await abrir(undefined);
  for (const s of [0, 100, 101, 200, 201, 350, 351, 500, 501, 650, 651, 800, 801, 2000]) {
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(mesAMano("2026-10", 60000, s, 50, 50))]);
    await p.reload();
    assert.equal(await texto(p, "#totalIncentivo"), EUR.format(incentivoPDF(60000, s, 50, 50)), "score " + s);
  }
  await cerrar(p);
});

test("CARE y seguros tienen cada uno sus 4 tramos", async () => {
  const p = await abrir(undefined);
  const casos = [
    // [CARE, seguros, × CARE, × seguros]
    [34, 29, "0,25", "0,25"], [35, 30, "0,75", "0,75"], [39, 31, "0,75", "0,75"],
    [40, 32, "1", "1"], [44, 37, "1", "1"], [45, 38, "1,25", "1,25"], [80, 90, "1,25", "1,25"]
  ];
  for (const [c, g, mc, mg] of casos) {
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(mesAMano("2026-10", 60000, 400, c, g))]);
    await p.reload();
    assert.equal(await texto(p, "#lvlCare"), "× " + mc, "CARE " + c + " %");
    assert.equal(await texto(p, "#lvlSeg"), "× " + mg, "seguros " + g + " %");
    assert.equal(await texto(p, "#totalIncentivo"), EUR.format(incentivoPDF(60000, 400, c, g)));
    assert.equal(await p.locator("#stCare i").count(), 4);
  }
  await cerrar(p);
});

test("9 de 20 es un 45 % justo y ya entra en el tramo alto pese a la coma flotante", async () => {
  const p = await abrir(mesAMano("2026-10", 60000, 400, 9, 9, 20));
  assert.equal(await texto(p, "#lvlCare"), "× 1,25");
  await cerrar(p);
});

/* ===== Los meses de antes siguen con la fórmula del email ===== */

test("septiembre de 2026 sigue con la fórmula del email: su ejemplo da 563,83 €", async () => {
  const p = await abrir(mesAMano("2026-09", 55000, 346, 48, 45));
  await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), "563,83 €");
  assert.equal(await p.locator("#stCare i").count(), 3);
  assert.equal(await p.locator("#stFact i").count(), 5);
  await cerrar(p);
});

test("el total del año suma cada mes con su fórmula", async () => {
  const e = mesAMano("2026-10", 48000, 346, 48, 45);
  Object.assign(e.overrides, mesAMano("2026-09", 55000, 346, 48, 45).overrides);
  // El total del año solo cuenta los meses con ventas
  e.ventas = [
    { id: "a", date: "2026-09-10", ts: 1, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] },
    { id: "b", date: "2026-10-10", ts: 2, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] }
  ];
  const p = await abrir(e);
  assert.equal(await texto(p, "#yearTotal"), "Total estimado 2026: " + EUR.format(563.83 + 225));
  await cerrar(p);
});

/* ===== Lo que ya había guardado en cada móvil ===== */

test("lo guardado antes del PDF se migra: la fórmula del email pasa a los meses de antes con sus retoques", async () => {
  const viejo = mesAMano("2026-09", 55000, 346, 48, 45, 100, {
    cfg: {
      fact: [{ hasta: 5000, pct: 0 }, { hasta: 20000, pct: 0.10 }, { hasta: 46000, pct: 0.15 }, { hasta: 70000, pct: 0.25 }, { hasta: null, pct: 0.30 }],
      score: [{ hasta: 100, mult: 1 }, { hasta: 250, mult: 1.5 }, { hasta: 375, mult: 2.25 }, { hasta: 500, mult: 2.5 }, { hasta: null, mult: 3 }],
      at: { t1: 25, t2: 45, m1: 0.25, m2: 0.75, m3: 1.4 }, col: 1
    }
  });
  viejo.ventas = [{ id: "a", date: "2026-09-10", ts: 1, amount: 1000, score: 10, care: true, seguro: false, items: [] }];
  viejo.overrides["2026-09"].factBase = 1000; viejo.overrides["2026-09"].scoreBase = 10;
  viejo.overrides["2026-09"].nCareBase = 1; viejo.overrides["2026-09"].nAtBase = 1; viejo.overrides["2026-09"].nSegBase = 0;
  const p = await abrir(viejo);
  const g = await guardado(p);
  assert.equal(g.cfg.desde, "2026-10");
  assert.equal(g.cfg.fact.length, 7);
  assert.deepEqual(g.cfg.care.map(t => t.desde), [0, 35, 40, 45]);
  assert.deepEqual(g.cfg.seg.map(t => t.desde), [0, 30, 32, 38]);
  assert.equal(g.cfgAnt.length, 1);
  assert.equal(g.cfgAnt[0].desde, null);
  assert.equal(g.cfgAnt[0].care[2].mult, 1.4, "se conserva el retoque de la fórmula del email");
  assert.equal(g.ventas.length, 1, "las ventas siguen ahí");
  await p.click("#prevM");
  // En la del email los tramos de attach eran los mismos para los dos: 309,37 × 1,4 × 1,4 = 606,37
  assert.equal(await texto(p, "#totalIncentivo"), "606,37 €");
  // Abrir otra vez no vuelve a migrar ni cambia nada
  await p.reload();
  assert.deepEqual(await guardado(p), g);
  await cerrar(p);
});

test("lo guardado sin fórmula propia también se migra y septiembre no cambia", async () => {
  const viejo = mesAMano("2026-09", 55000, 346, 48, 45);
  viejo.ventas = [{ id: "a", date: "2026-09-10", ts: 1, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] }];
  const p = await abrir(viejo);
  const g = await guardado(p);
  assert.equal(g.cfgAnt[0].care[2].mult, 1.35);
  await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), "563,83 €");
  await cerrar(p);
});

test("importar una copia de antes del PDF la migra igual", async () => {
  const p = await abrir(undefined);
  const copia = mesAMano("2026-09", 55000, 346, 48, 45, 100, {
    cfg: {
      fact: [{ hasta: 5000, pct: 0 }, { hasta: 20000, pct: 0.10 }, { hasta: 46000, pct: 0.15 }, { hasta: 70000, pct: 0.25 }, { hasta: null, pct: 0.30 }],
      score: [{ hasta: 100, mult: 1 }, { hasta: 250, mult: 1.5 }, { hasta: 375, mult: 2.25 }, { hasta: 500, mult: 2.5 }, { hasta: null, mult: 3 }],
      at: { t1: 25, t2: 45, m1: 0.25, m2: 0.75, m3: 1.35 }, col: 1
    }
  });
  copia.ventas = [{ id: "a", date: "2026-09-10", ts: 1, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] }];
  await p.setInputFiles("#fileImport", { name: "copia.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(copia)) });
  await p.click("#askYes");
  await p.waitForFunction(() => document.getElementById("toastMsg").textContent.includes("importada"));
  const g = await guardado(p);
  assert.equal(g.cfg.fact.length, 7);
  assert.equal(g.cfgAnt[0].fact.length, 5);
  await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), "563,83 €");
  await cerrar(p);
});

/* ===== Ajustes ===== */

// Ajustes abre con las tablas de la fórmula plegadas: hay que desplegarlas para tocarlas
async function abrirTablas(p) {
  await p.click("#btnCfg");
  assert.ok(await p.locator("#cfgTablas").isHidden(), "las tablas empiezan plegadas");
  assert.ok(await p.locator("#cfgReset").isHidden(), "sin tablas a la vista no hay Valores del PDF");
  await p.click("#cfgVerTablas");
}

test("en Ajustes se cambia desde qué mes cuenta la fórmula del PDF", async () => {
  const p = await abrir(mesAMano("2026-09", 48000, 346, 48, 45));
  await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), EUR.format(
    // Con la del email: 48.000 × 0,25 % = 120 → × 2,25 = 270 → × 1,35 × 1,35
    Math.round(270 * 1.35 * 1.35 * 100) / 100));
  await abrirTablas(p);
  assert.equal(await p.inputValue("#cfgDesde"), "2026-10");
  assert.equal(await p.locator("#cfgCare tr").count(), 4);
  assert.equal(await p.locator("#cfgSeg tr").count(), 4);
  assert.equal(await p.locator("#cfgFact tr").count(), 7);
  await p.fill("#cfgDesde", "2026-09");
  await p.click("#cfgSave");
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €");
  assert.equal((await guardado(p)).cfg.desde, "2026-09");
  await cerrar(p);
});

test("los tramos de attach se editan por separado y se validan", async () => {
  const p = await abrir(mesAMano("2026-10", 48000, 346, 36, 45));
  assert.equal(await texto(p, "#lvlCare"), "× 0,75");
  await abrirTablas(p);
  await p.fill("#cfCD1", "37");
  await p.click("#cfgSave");
  assert.equal(await texto(p, "#lvlCare"), "× 0,25");
  assert.equal(await texto(p, "#lvlSeg"), "× 1,25", "seguros no se toca");
  await abrirTablas(p);
  await p.fill("#cfGD2", "20");
  await p.click("#cfgSave");
  assert.match(await texto(p, "#toastMsg"), /menor a mayor/);
  assert.equal((await guardado(p)).cfg.seg[2].desde, 32, "no se guarda");
  await cerrar(p);
});

test("Valores del PDF no cambia nada si se cierra sin guardar", async () => {
  const p = await abrir(mesAMano("2026-10", 48000, 346, 36, 45));
  await abrirTablas(p);
  await p.fill("#cfCD1", "37");
  await p.click("#cfgSave");
  assert.equal(await texto(p, "#lvlCare"), "× 0,25");
  await abrirTablas(p);
  await p.click("#cfgReset");
  assert.equal(await p.inputValue("#cfCD1"), "35");
  await p.keyboard.press("Escape");
  await p.reload();
  assert.equal(await texto(p, "#lvlCare"), "× 0,25");
  assert.equal((await guardado(p)).cfg.care[1].desde, 37);
  // Y guardando sí vuelve a los del PDF
  await abrirTablas(p);
  await p.click("#cfgReset");
  await p.click("#cfgSave");
  assert.equal(await texto(p, "#lvlCare"), "× 0,75");
  await cerrar(p);
});

/* ===== Lo que se enseña alrededor ===== */

test("con ventas reales, en el 35 % justo de CARE avisa de que la próxima sin CARE baja", async () => {
  const ventas = [];
  for (let i = 0; i < 20; i++)
    ventas.push({ id: "v" + i, date: "2026-10-0" + (1 + i % 9), ts: i, amount: 2500, score: 20, care: i < 7, seguro: i < 9, items: [] });
  const p = await abrir({ ventas, overrides: {} });
  assert.equal(await texto(p, "#lvlCare"), "× 0,75");
  assert.match(await texto(p, "#hCare"), /próxima sin CARE te baja/);
  assert.match(await texto(p, "#tip"), /CARE te baja a × 0,25/);
  await cerrar(p);
});

test("lo que falta para subir propone los CARE que llevan al siguiente tramo del PDF", async () => {
  // Sin ninguna venta apuntada no se proponen movimientos: se pone una suelta
  const e = mesAMano("2026-10", 48000, 346, 33, 45);
  e.ventas = [{ id: "a", date: "2026-10-05", ts: 1, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] }];
  const p = await abrir(e);
  const vistos = new Set();
  for (let i = 0; i < 4; i++) {
    vistos.add(await texto(p, "#levs"));
    await p.click("#levs");
    await p.waitForTimeout(250);
  }
  // 33 de 100: con 3 más, 36/103 = 34,95 % no llega; con 4, 37/104 = 35,6 % sí
  const need = Math.ceil((35 * 100 - 100 * 33) / 65);
  assert.ok([...vistos].some(t => t.includes(need + " CARE")), [...vistos].join(" | "));
  await cerrar(p);
});

test("Cómo se calcula enseña las tablas del mes en vista", async () => {
  const p = await abrir({ ventas: [], overrides: {} });
  await p.click("#btnInfo");
  assert.equal(await p.locator("#infoFact tr").count(), 8);
  assert.equal(await p.locator("#infoCare tr").count(), 5);
  assert.match(await texto(p, "#infoSeg"), /38 % o más/);
  assert.match(await texto(p, "#infoCual"), /piloto/);
  await p.keyboard.press("Escape");
  await p.click("#prevM");
  await p.click("#btnInfo");
  assert.equal(await p.locator("#infoFact tr").count(), 6);
  assert.match(await texto(p, "#infoCual"), /email/);
  await cerrar(p);
});

test("la app abre sin datos guardados y sin errores", async () => {
  const p = await abrir(undefined);
  assert.equal(await texto(p, "#totalIncentivo"), "0,00 €");
  await cerrar(p);
});

/* ===== Lo que falta para el siguiente tramo, en las fichas ===== */

// 40 ventas de 1.400 €: las primeras con CARE y las últimas con seguro
function mesDeVentas(care, seg, n = 40) {
  const ventas = [];
  for (let i = 0; i < n; i++)
    ventas.push({ id: "v" + i, date: "2026-10-" + String(1 + i % 14).padStart(2, "0"), ts: i, amount: 1400, score: 12, care: i < care, seguro: i >= n - seg, items: [] });
  return { ventas, overrides: {} };
}

test("la ficha de seguros dice cuántos faltan para el siguiente tramo, igual que la línea de movimientos", async () => {
  // 13 de 40 = 32,5 % (× 1): 13/41 = 31,7 % ya baja, y para el 38 % hacen falta 4 más, 17/44 = 38,6 %
  const p = await abrir(mesDeVentas(18, 13));
  const h = await texto(p, "#hSeg");
  assert.match(h, /próxima sin seguro te baja/);
  assert.match(h, /Con 4 seguros más, × 1,25/);
  const vistos = new Set();
  for (let i = 0; i < 5; i++) { vistos.add(await texto(p, "#levs")); await p.click("#levs"); await p.waitForTimeout(250); }
  assert.ok([...vistos].some(t => /4 seguros más/.test(t)), [...vistos].join(" | "));
  await cerrar(p);
});

test("en el tramo más bajo la ficha lo dice en servicios, no en puntos", async () => {
  // 10 de 40 = 25 % de CARE: para el 35 % hacen falta 7, 17/47 = 36,2 % (con 6, 16/46 = 34,8 %)
  const p = await abrir(mesDeVentas(10, 13));
  assert.equal(await texto(p, "#hCare"), "Con 7 CARE más, × 0,75");
  await cerrar(p);
});

test("en el tramo alto no hay siguiente y solo queda el margen", async () => {
  const p = await abrir(mesDeVentas(30, 20));
  const h = await texto(p, "#hCare");
  assert.match(h, /^Aguantas \d+ unidades sin CARE$/);
  await cerrar(p);
});

test("con el aviso en rojo, lo que falta para subir va debajo sin teñirse", async () => {
  // 7 de 20 = 35 % justo de CARE: la próxima sin CARE baja; para el 40 % faltan 2 (9/22 = 40,9 %)
  const p = await abrir(mesDeVentas(7, 9, 20));
  assert.match(await texto(p, "#hCare"), /próxima sin CARE te baja\s*Con 2 CARE más, × 1/);
  const color = await p.$eval("#hCare .sig", e => getComputedStyle(e).fontWeight);
  assert.equal(color, "400");
  await cerrar(p);
});

/* ===== Parte 4 · Multiplicadores colectivos, mes a mes ===== */

// El ejemplo 1 del PDF (225 € tras las tres primeras partes) con datos de la Parte 4
function conP4(p4, delegacion, mk = "2026-11") {
  const e = mesAMano(mk, 48000, 346, 48, 45);
  e.overrides[mk].p4 = p4;
  if (delegacion) e.delegacion = delegacion;
  return e;
}

test("Parte 4: cada multiplicador cae en su tramo, justo en los cortes", async () => {
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  const casos = [
    // [datos del mes, delegación, multiplicador esperado]
    [{ resenas: 30 }, "grande", 0.95], [{ resenas: 31 }, "grande", 1], [{ resenas: 40 }, "grande", 1], [{ resenas: 41 }, "grande", 1.05],
    [{ resenas: 20 }, "mediana", 0.95], [{ resenas: 21 }, "mediana", 1], [{ resenas: 30 }, "mediana", 1], [{ resenas: 31 }, "mediana", 1.05],
    [{ resenas: 10 }, "pequena", 0.95], [{ resenas: 11 }, "pequena", 1], [{ resenas: 20 }, "pequena", 1], [{ resenas: 21 }, "pequena", 1.05],
    [{ resenas: 50 }, null, 1], // sin tamaño de delegación no se puede saber
    [{ llamadas: 64.9, calidad: 9 }, null, 0.95], [{ llamadas: 65, calidad: 7 }, null, 1], [{ llamadas: 79.9, calidad: 7 }, null, 1],
    [{ llamadas: 80, calidad: 7 }, null, 1.05], [{ llamadas: 95, calidad: 6.9 }, null, 0.95],
    [{ llamadas: 50 }, null, 0.95], [{ calidad: 5 }, null, 0.95], [{ llamadas: 85 }, null, 1], [{ calidad: 8 }, null, 1],
    [{ repar: 89.9 }, null, 0.95], [{ repar: 90 }, null, 1], [{ repar: 99.9 }, null, 1], [{ repar: 100 }, null, 1.05], [{ repar: 120 }, null, 1.05],
    // Objetivos: facturación del mes 48.000 €
    [{ obj: 48000, tienda: true }, null, 1.1], [{ obj: 48000 }, null, 1], [{ obj: 48000, tienda: false }, null, 1],
    [{ obj: 50000, tienda: true }, null, 1], [{ obj: 50000 }, null, 0.9], [{ obj: 50000, tienda: false }, null, 0.9],
    [{ tienda: true }, null, 1] // sin tu objetivo puesto no cuenta
  ];
  for (const [p4, del, m] of casos) {
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(conP4(p4, del))]);
    await p.reload();
    assert.equal(await texto(p, "#totalIncentivo"), EUR.format(trunc(225 * m)), JSON.stringify(p4) + " " + del);
  }
  await cerrar(p);
});

test("Parte 4: los cuatro a la vez multiplican el resultado de las tres primeras", async () => {
  const p = await abrir(conP4({ obj: 45000, tienda: true, resenas: 45, llamadas: 85, calidad: 8, repar: 100 }, "grande"), "2026-11-20T12:00:00");
  // 225 × 1,1 × 1,05 × 1,05 × 1,05 = 286,5121875
  assert.equal(await texto(p, "#totalIncentivo"), "286,51 €");
  const chain = await texto(p, "#chain");
  for (const l of ["OBJETIVOS", "RESEÑAS", "TELÉFONO", "SVT"]) assert.match(chain.toUpperCase(), new RegExp(l));
  assert.equal(await p.locator("#p4Chips .p4c.hi").count(), 4);
  await cerrar(p);
});

test("sin datos de la Parte 4 nada cambia y la ficha lo dice", async () => {
  const p = await abrir(mesAMano("2026-11", 48000, 346, 48, 45), "2026-11-20T12:00:00");
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €");
  assert.ok(!(await p.locator("#tileP4").isHidden()));
  assert.ok(await p.locator("#p4Chips").isHidden(), "sin datos, la ficha es una sola línea");
  assert.match(await texto(p, "#hP4"), /Pon tu objetivo y los datos de la tienda/);
  assert.match(await texto(p, "#metaTxt"), /Pon tu objetivo del mes/);
  await cerrar(p);
});

test("el objetivo y los datos de la tienda se ponen desde la app y van mes a mes", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  Object.assign(e.overrides, mesAMano("2026-10", 48000, 346, 48, 45).overrides);
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.click("#btnMeta");
  await p.fill("#metaInput", "45.000");
  await p.click('#p4Tienda [data-v="1"]');
  await p.click('#p4Del [data-v="grande"]');
  await p.fill("#p4Resenas", "45");
  assert.match(await texto(p, "#p4rRes"), /× 1,05/);
  assert.match(await texto(p, "#p4Total"), /247,50|259,87/);
  await p.click("#metaGuardar");
  // 225 × 1,1 × 1,05 = 259,875
  assert.equal(await texto(p, "#totalIncentivo"), "259,87 €");
  assert.match(await texto(p, "#metaTxt"), /Objetivo cumplido/);
  const g = await guardado(p);
  assert.deepEqual(g.overrides["2026-11"].p4, { obj: 45000, tienda: true, resenas: 45 });
  assert.equal(g.delegacion, "grande");
  // Octubre no tiene nada de esto
  await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €");
  await p.click("#btnMeta");
  assert.equal(await p.inputValue("#metaInput"), "");
  await p.keyboard.press("Escape");
  // Y al volver a abrir, noviembre sigue con lo suyo y se puede actualizar
  await p.reload();
  await p.click("#btnMeta");
  assert.equal(await p.inputValue("#metaInput"), "45000");
  await p.fill("#p4Resenas", "");
  await p.click("#metaGuardar");
  assert.equal(await texto(p, "#totalIncentivo"), "247,50 €");
  await cerrar(p);
});

test("con objetivo puesto: cuánto falta, el ritmo diario y lo que ganas al cumplirlo", async () => {
  const ventas = [];
  for (let i = 0; i < 40; i++)
    ventas.push({ id: "v" + i, date: "2026-11-" + String(1 + i % 17).padStart(2, "0"), ts: i, amount: 1400, score: 12, care: i < 18, seguro: i >= 24, items: [] });
  const p = await abrir({ ventas, overrides: { "2026-11": { p4: { obj: 60000, tienda: true } } } }, "2026-11-18T12:00:00");
  assert.match(await texto(p, "#metaTxt"), /te faltan 4\.000 €/);
  assert.match(await texto(p, "#proj"), /para tu objetivo, 500 €\/día/);
  const vistos = new Set();
  for (let i = 0; i < 5; i++) { vistos.add(await texto(p, "#levs")); await p.click("#levs"); await p.waitForTimeout(250); }
  assert.ok([...vistos].some(t => /4\.000 € para tu objetivo/.test(t)), [...vistos].join(" | "));
  // Una venta que lo cruza lo celebra
  await p.fill("#fAmount", String(4100 * 1.21)); await p.click("#btnSave");
  assert.match(await texto(p, "#toastMsg"), /Objetivo del mes cumplido/);
  assert.match(await texto(p, "#hP4"), /Tu objetivo ✓ · tienda ✓/);
  await cerrar(p);
});

test("en los meses con la fórmula del email la Parte 4 no existe", async () => {
  const e = mesAMano("2026-09", 55000, 346, 48, 45);
  e.overrides["2026-09"].p4 = { obj: 50000, tienda: true, resenas: 60, repar: 100 };
  e.delegacion = "grande";
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.click("#prevM"); await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), "563,83 €");
  assert.ok(await p.locator("#tileP4").isHidden());
  assert.match(await texto(p, "#metaTxt"), /Objetivo cumplido/);
  await p.click("#btnMeta");
  assert.ok(!(await p.locator("#p4Viejo").isHidden()));
  await p.keyboard.press("Escape");
  await p.click("#btnInfo");
  assert.match(await texto(p, "#infoP4"), /no tenía esta parte/);
  await cerrar(p);
});

test("Cómo se calcula enseña las tablas de la Parte 4", async () => {
  const p = await abrir({ ventas: [], overrides: {} }, "2026-11-20T12:00:00");
  await p.click("#btnInfo");
  const t = await texto(p, "#infoP4");
  assert.match(t, /hasta 30\s+hasta 20\s+hasta 10\s+× 0,95/);
  assert.match(t, /más de 40\s+más de 30\s+más de 20\s+× 1,05/);
  assert.match(t, /80 % o más, con nota 7 o más\s+× 1,05/);
  assert.match(t, /Los dos\s+× 1,1/);
  await cerrar(p);
});

test("la copia de seguridad lleva los datos de la Parte 4 y el tamaño de la delegación", async () => {
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  const copia = conP4({ obj: 45000, tienda: true, resenas: 45 }, "grande");
  copia.ventas = [{ id: "a", date: "2026-11-10", ts: 1, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] }];
  await p.setInputFiles("#fileImport", { name: "c.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(copia)) });
  await p.click("#askYes");
  await p.waitForFunction(() => document.getElementById("toastMsg").textContent.includes("importada"));
  assert.equal(await texto(p, "#totalIncentivo"), "259,87 €");
  assert.equal((await guardado(p)).delegacion, "grande");
  await cerrar(p);
});

/* ===== Auditoría: meses al azar contra la fórmula escrita aparte ===== */

test("200 meses al azar, con y sin datos de la Parte 4, cuadran al céntimo con el PDF", async () => {
  let seed = 2026;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const quizas = (v, prob = 0.6) => (rnd() < prob ? v : undefined);
  // Attach con enteros, sin coma flotante: num/den >= desde %
  const multAt = (t, num, den) => den === 0 ? (num > 0 ? t[t.length - 1][1] : t[0][1])
    : t.reduce((m, [d, x]) => (num * 100 >= d * den ? x : m), t[0][1]);
  const r2 = x => Math.round(x * 100 + 1e-6) / 100;
  const p = await abrir(undefined, "2026-11-25T12:00:00");
  for (let i = 0; i < 200; i++) {
    const ventas = [];
    const n = ri(1, 80), escala = [0.4, 1, 2, 3][ri(0, 3)];
    for (let k = 0; k < n; k++) {
      const acc = rnd() < 0.12;
      const v = { id: "v" + k, date: "2026-11-" + String(ri(1, 25)).padStart(2, "0"), ts: k, amount: Math.round(rnd() * 2500 * escala * 100) / 100,
        score: ri(0, 25), care: !acc && rnd() < 0.42, seguro: !acc && rnd() < 0.36, acc, items: [] };
      if (!acc && rnd() < 0.12) v.uds = 2;
      ventas.push(v);
    }
    const fact = r2(ventas.reduce((a, v) => a + v.amount, 0)), score = ventas.reduce((a, v) => a + v.score, 0);
    const p4 = {};
    if (rnd() < 0.7) {
      Object.assign(p4, {
        obj: quizas(Math.round(fact * (0.7 + rnd() * 0.6) / 100) * 100), tienda: quizas(rnd() < 0.5),
        resenas: quizas(ri(0, 60)), llamadas: quizas(ri(50, 100)), calidad: quizas(ri(50, 100) / 10), repar: quizas(ri(80, 115))
      });
      Object.keys(p4).forEach(k => p4[k] === undefined && delete p4[k]);
    }
    const del = [undefined, "grande", "mediana", "pequena"][ri(0, 3)];
    const st = { ventas, overrides: Object.keys(p4).length ? { "2026-11": { p4 } } : {}, delegacion: del };
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(st)]);
    await p.reload();
    // Partes 1 a 3
    const nAt = ventas.reduce((a, v) => a + (v.uds != null ? v.uds : (v.acc ? 0 : 1)), 0);
    const nC = ventas.filter(v => v.care).length, nG = ventas.filter(v => v.seguro).length;
    const p1 = trunc(fact * hasta(PDF.fact, fact) / 100), p2 = trunc(p1 * hasta(PDF.score, score));
    const p3 = trunc(p2 * multAt(PDF.care, nC, nAt) * multAt(PDF.seg, nG, nAt));
    // Parte 4, según el texto del PDF
    const corte = { grande: [30, 40], mediana: [20, 30], pequena: [10, 20] }[del];
    const mRes = p4.resenas == null || !corte ? 1 : p4.resenas <= corte[0] ? 0.95 : p4.resenas <= corte[1] ? 1 : 1.05;
    const ll = p4.llamadas, q = p4.calidad;
    const mTel = (ll != null && ll < 65) || (q != null && q < 7) ? 0.95 : (ll != null && q != null ? (ll >= 80 ? 1.05 : 1) : 1);
    const mSat = p4.repar == null ? 1 : p4.repar >= 100 ? 1.05 : p4.repar >= 90 ? 1 : 0.95;
    const mObj = p4.obj == null ? 1 : [0.9, 1, 1.1][(fact >= p4.obj ? 1 : 0) + (p4.tienda === true ? 1 : 0)];
    const esperado = trunc(p3 * mObj * mRes * mTel * mSat);
    assert.equal(await texto(p, "#totalIncentivo"), EUR.format(esperado), "mes " + i + ": " + JSON.stringify({ fact, score, nAt, nC, nG, p4, del }));
  }
  await cerrar(p);
});

test("Borrar mes quita las ventas pero no el objetivo ni los datos de la tienda", async () => {
  const e = conP4({ obj: 45000, tienda: true }, "grande");
  e.ventas = [{ id: "a", date: "2026-11-10", ts: 1, amount: 100, score: 1, care: false, seguro: false, items: [] }];
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.click("#btnWipe"); await p.click("#askYes");
  const g = await guardado(p);
  assert.equal(g.ventas.length, 0);
  assert.deepEqual(g.overrides["2026-11"], { p4: { obj: 45000, tienda: true } });
  assert.match(await texto(p, "#metaTxt"), /Objetivo 45\.000 €/);
  await cerrar(p);
});

/* ===== Objetivo del mes anterior, datos de tienda compartidos, meses cerrados y ejemplo ===== */

const PORTAPAPELES = { permissions: ["clipboard-read", "clipboard-write"] };
// Sin hoja de compartir, la app copia al portapapeles
const sinHojaCompartir = p => p.addInitScript(() => { try { Object.defineProperty(navigator, "share", { value: undefined }); } catch (e) {} });

test("en un mes nuevo se ofrece el objetivo del anterior en un toque", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  e.overrides["2026-09"] = { p4: { obj: 50000 } };
  e.overrides["2026-10"] = { p4: { obj: 60000, tienda: true } };
  const p = await abrir(e, "2026-11-20T12:00:00");
  assert.match(await texto(p, "#hP4"), /En octubre era de 60\.000 €/);
  await p.click("#btnMeta");
  assert.equal(await texto(p, "#p4Prev"), "Como en octubre: 60.000 €");
  await p.click("#p4Prev");
  assert.equal(await p.inputValue("#metaInput"), "60000");
  assert.ok(await p.locator("#p4Prev").isHidden());
  // El de la tienda no se arrastra: eso es de cada mes
  assert.match(await texto(p, "#p4rObj"), /sin marcar/);
  await p.click("#metaGuardar");
  assert.deepEqual((await guardado(p)).overrides["2026-11"].p4, { obj: 60000 });
  await cerrar(p);
});

test("los datos de la tienda se comparten con un código y otro comercial los pega", async () => {
  // Quien los comparte
  const a = await abrir(conP4({ obj: 70000 }, null), "2026-11-20T12:00:00", PORTAPAPELES);
  await a.click("#btnMeta");
  await a.click('#p4Tienda [data-v="1"]');
  await a.click('#p4Del [data-v="grande"]');
  await a.fill("#p4Resenas", "42"); await a.fill("#p4Llamadas", "82"); await a.fill("#p4Calidad", "8,1"); await a.fill("#p4Repar", "95");
  await a.evaluate(() => { navigator.share = undefined; });
  await a.click("#p4Compartir");
  await a.waitForFunction(() => /copiados/.test(document.getElementById("toastMsg").textContent));
  const msg = await a.evaluate(() => navigator.clipboard.readText());
  assert.match(msg, /INC-T1 2026-11 d=g t=1 r=42 l=82 c=8\.1 s=95/);
  assert.match(msg, /Reseñas: 42 \(delegación grande\)/);
  assert.doesNotMatch(msg, /70/, "el objetivo de cada uno no se comparte");
  await cerrar(a);
  // Quien los recibe, con su propio objetivo
  const b = await abrir(conP4({ obj: 45000 }, null), "2026-11-20T12:00:00", PORTAPAPELES);
  await b.evaluate(t => navigator.clipboard.writeText(t), msg);
  await b.click("#btnMeta");
  await b.click("#p4Pegar");
  await b.waitForFunction(() => /cargados/.test(document.getElementById("p4PegarMsg").textContent));
  assert.ok(await b.locator("#p4PegarTxt").isHidden(), "el cuadro de pegar a mano se va solo");
  assert.equal(await b.inputValue("#p4Resenas"), "42");
  assert.equal(await b.inputValue("#p4Calidad"), "8,1");
  assert.equal(await b.inputValue("#metaInput"), "45000", "su objetivo no se toca");
  assert.match(await texto(b, "#p4PegarMsg"), /Datos de noviembre cargados/);
  await b.click("#metaGuardar");
  const g = await guardado(b);
  assert.deepEqual(g.overrides["2026-11"].p4, { obj: 45000, tienda: true, resenas: 42, llamadas: 82, calidad: 8.1, repar: 95 });
  assert.equal(g.delegacion, "grande");
  // 225 × 1,1 × 1,05 × 1,05 = 272,86875
  assert.equal(await texto(b, "#totalIncentivo"), "272,86 €");
  await cerrar(b);
});

test("sin permiso para leer el portapapeles se pega a mano, y un código de otro mes lleva a ese mes", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  Object.assign(e.overrides, mesAMano("2026-10", 48000, 346, 48, 45).overrides);
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.click("#btnMeta");
  await p.click("#p4Pegar");
  assert.ok(!(await p.locator("#p4PegarTxt").isHidden()));
  await p.fill("#p4PegarTxt", "hola, esto no es nada");
  assert.equal(await p.inputValue("#p4Resenas"), "");
  await p.fill("#p4PegarTxt", "🏬 Datos de la tienda · Octubre de 2026\nlo que sea\nINC-T1 2026-10 d=p t=0 s=101");
  assert.match(await texto(p, "#monthTitle"), /Octubre/);
  assert.match(await texto(p, "#p4Mes"), /Octubre/);
  assert.equal(await p.inputValue("#p4Repar"), "101");
  assert.match(await texto(p, "#p4PegarMsg"), /te he llevado a ese mes/);
  await p.click("#metaGuardar");
  const g = await guardado(p);
  assert.deepEqual(g.overrides["2026-10"].p4, { tienda: false, repar: 101 });
  assert.equal(g.delegacion, "pequena");
  assert.equal(g.overrides["2026-11"].p4, undefined);
  await cerrar(p);
});

test("un mes cerrado no habla en presente, y el resumen lleva el objetivo y la tienda", async () => {
  const e = mesAMano("2026-10", 48000, 346, 48, 45);
  e.overrides["2026-10"].p4 = { obj: 52000, tienda: true, resenas: 45 };
  Object.assign(e.overrides, mesAMano("2026-11", 48000, 346, 48, 45).overrides);
  e.overrides["2026-11"].p4 = { obj: 50000, repar: 80 };
  e.delegacion = "grande";
  const p = await abrir(e, "2026-11-20T12:00:00", PORTAPAPELES);
  await sinHojaCompartir(p); await p.reload();
  assert.match(await texto(p, "#metaTxt"), /te faltan 2\.000 €/);
  await p.click("#btnShare");
  await p.waitForFunction(() => /copiado/.test(document.getElementById("toastMsg").textContent));
  const resumen = blanco(await p.evaluate(() => navigator.clipboard.readText()));
  assert.match(resumen, /Objetivo 50\.000 € \(faltan 2\.000 €\)/);
  assert.match(resumen, /Tienda: objetivos × 0,9, SVT × 0,95/);
  await p.click("#prevM");
  assert.match(await texto(p, "#metaTxt"), /te quedaste a 4\.000 €/);
  assert.match(await texto(p, "#hP4"), /Te quedaste a 4\.000 € de tu objetivo/);
  await p.click("#btnMeta");
  assert.match(await texto(p, "#p4rObj"), /no llegaste: hiciste 48\.000 €, te quedaste a 4\.000 €/);
  await cerrar(p);
});

test("el mes de ejemplo trae objetivo y datos de tienda, y se van al borrarlo", async () => {
  const p = await abrir({ ventas: [], overrides: {} }, "2026-11-20T12:00:00");
  await p.click("#btnLista");
  await p.click("#verEjemplo");
  assert.match(await texto(p, "#metaTxt"), /Objetivo 55\.000 €/);
  assert.equal(await p.locator("#p4Chips .p4c.hi").count(), 1, "teléfono × 1,05");
  assert.match(await texto(p, "#chain"), /TELÉFONO/i);
  await p.click("#btnQuitarEjemplo");
  const g = await guardado(p);
  assert.deepEqual(g.overrides, {});
  assert.match(await texto(p, "#metaTxt"), /Pon tu objetivo del mes/);
  await cerrar(p);
});

test("el ejemplo no pisa el objetivo que ya tenías", async () => {
  const p = await abrir({ ventas: [], overrides: { "2026-11": { p4: { obj: 70000 } } } }, "2026-11-20T12:00:00");
  await p.click("#btnLista");
  await p.click("#verEjemplo");
  assert.match(await texto(p, "#metaTxt"), /Objetivo 70\.000 €/);
  await p.click("#btnQuitarEjemplo");
  assert.deepEqual((await guardado(p)).overrides["2026-11"].p4, { obj: 70000 });
  await cerrar(p);
});

/* ===== Retoques visuales ===== */

test("un mes sin ventas no se pinta en rojo", async () => {
  const p = await abrir({ ventas: [], overrides: {} }, "2026-11-20T12:00:00");
  assert.match(await texto(p, "#chain"), /Apunta tu primera venta del mes/);
  assert.equal(await p.locator("#chain .cv.lo").count(), 0);
  assert.equal(await texto(p, "#lvlCare"), "—");
  assert.equal(await texto(p, "#lvlSeg"), "—");
  // Un mes pasado sin nada lo dice en pasado
  await p.click("#prevM");
  assert.match(await texto(p, "#chain"), /no tiene ventas apuntadas/);
  // Con un suelto ya hay mes: el × 0,25 es de verdad y se enseña
  const q = await abrir({ ventas: [{ id: "a", date: "2026-11-10", ts: 1, amount: 30, score: 2, care: false, seguro: false, acc: true, items: [] }], overrides: {} }, "2026-11-20T12:00:00");
  assert.equal(await texto(q, "#lvlCare"), "× 0,25");
  assert.match(await texto(q, "#chain"), /VENTAS/i);
  await cerrar(q);
  await cerrar(p);
});

test("la ficha de tienda vacía es una línea y se despliega en cuanto hay un dato", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  e.overrides["2026-11"].p4 = { llamadas: 85 };
  const p = await abrir(e, "2026-11-20T12:00:00");
  assert.ok(!(await p.locator("#p4Chips").isHidden()), "con un dato, salen las casillas");
  assert.match(await texto(p, "#p4Chips"), /TELÉFONO\s+—/i, "falta la nota: aún × 1");
  await cerrar(p);
});

test("el ✎ de facturación se puede cancelar sin tocar nada", async () => {
  const p = await abrir(mesAMano("2026-11", 48000, 346, 48, 45), "2026-11-20T12:00:00");
  await p.click("#editFact");
  await p.fill("#ovInput", "99000");
  await p.click("#ovCancelar");
  assert.ok(!(await p.locator("#dlgOverride").isVisible()));
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €");
  await cerrar(p);
});

/* ===== Plus mes a mes, copia por la hoja de compartir y novedades ===== */

const ventaSuelta = (id, date) => ({ id, date, ts: 1, amount: 0, score: 0, care: false, seguro: false, acc: true, items: [] });

test("el plus que había para todos los meses pasa a cada mes con datos, y desde ahí va mes a mes", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  Object.assign(e.overrides, mesAMano("2026-10", 48000, 346, 48, 45).overrides);
  e.overrides["2026-12"] = { p4: { obj: 50000 } }; // un mes futuro no se lleva el plus
  e.ventas = [ventaSuelta("a", "2026-09-10")];
  e.plus = 100;
  const p = await abrir(e, "2026-11-20T12:00:00");
  const g = await guardado(p);
  assert.equal(g.plus, undefined);
  assert.equal(g.overrides["2026-09"].plus, 100);
  assert.equal(g.overrides["2026-10"].plus, 100);
  assert.equal(g.overrides["2026-11"].plus, 100);
  assert.equal(g.overrides["2026-12"].plus, undefined);
  assert.equal(await texto(p, "#totalIncentivo"), "325,00 €", "225 + 100, como antes");
  // Noviembre pasa a 150 y octubre se queda en 100
  await p.click("#btnCfg");
  assert.match(await texto(p, "#cfgPlusLbl"), /Noviembre de 2026/);
  assert.equal(await p.inputValue("#cfgPlus"), "100");
  await p.fill("#cfgPlus", "150");
  await p.click("#cfgSave");
  assert.equal(await texto(p, "#totalIncentivo"), "375,00 €");
  assert.match(await texto(p, "#chain"), /\+ 150 €/);
  await p.click("#prevM");
  assert.equal(await texto(p, "#totalIncentivo"), "325,00 €");
  await cerrar(p);
});

test("en un mes sin plus se ofrece el del anterior de un toque", async () => {
  const e = mesAMano("2026-12", 48000, 346, 48, 45);
  e.overrides["2026-10"] = { plus: 100 };
  e.overrides["2026-11"] = { plus: 150 };
  const p = await abrir(e, "2026-12-10T12:00:00");
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €", "diciembre aún no tiene plus");
  await p.click("#btnCfg");
  assert.equal(await p.inputValue("#cfgPlus"), "");
  assert.equal(await texto(p, "#cfgPlusPrev"), "Como en noviembre: 150 €");
  await p.click("#cfgPlusPrev");
  assert.equal(await p.inputValue("#cfgPlus"), "150");
  assert.ok(await p.locator("#cfgPlusPrev").isHidden());
  await p.click("#cfgSave");
  assert.equal(await texto(p, "#totalIncentivo"), "375,00 €");
  // Borrar mes quita las ventas, no el plus
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("incentivos:v1")); s.ventas = [{ id: "z", date: "2026-12-03", ts: 1, amount: 10, score: 0, care: false, seguro: false, acc: true, items: [] }]; localStorage.setItem("incentivos:v1", JSON.stringify(s)); });
  await p.reload();
  await p.click("#btnWipe"); await p.click("#askYes");
  assert.equal((await guardado(p)).overrides["2026-12"].plus, 150);
  await cerrar(p);
});

test("una copia de antes, con el plus de siempre, se reparte por meses al importarla", async () => {
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  const copia = mesAMano("2026-11", 48000, 346, 48, 45);
  copia.ventas = [ventaSuelta("a", "2026-11-10"), ventaSuelta("b", "2026-08-10")];
  copia.plus = 80;
  await p.setInputFiles("#fileImport", { name: "c.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(copia)) });
  await p.click("#askYes");
  await p.waitForFunction(() => document.getElementById("toastMsg").textContent.includes("importada"));
  const g = await guardado(p);
  assert.equal(g.plus, undefined);
  assert.equal(g.overrides["2026-08"].plus, 80);
  assert.equal(g.overrides["2026-11"].plus, 80);
  assert.equal(await texto(p, "#totalIncentivo"), "305,00 €");
  await cerrar(p);
});

test("Guardar copia abre la hoja de compartir con el archivo", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  e.ventas = [ventaSuelta("a", "2026-11-10")];
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.evaluate(() => {
    navigator.canShare = d => !!(d && d.files && d.files.length);
    navigator.share = async d => { window.__compartido = { nombre: d.files[0].name, tipo: d.files[0].type, texto: await d.files[0].text() }; };
  });
  await p.click("#btnExport");
  await p.waitForFunction(() => window.__compartido);
  const c = await p.evaluate(() => window.__compartido);
  assert.equal(c.nombre, "incentivos-2026-11-20.json");
  assert.equal(c.tipo, "application/json");
  assert.equal(JSON.parse(c.texto).ventas.length, 1);
  assert.equal((await guardado(p)).lastExport, "2026-11-20");
  // Si se cierra la hoja sin mandar nada, no cuenta como copia hecha
  await p.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("incentivos:v1")); delete s.lastExport; localStorage.setItem("incentivos:v1", JSON.stringify(s));
  });
  await p.reload();
  await p.evaluate(() => {
    navigator.canShare = () => true;
    navigator.share = async () => { throw new DOMException("cancelado", "AbortError"); };
  });
  await p.click("#btnExport");
  await p.waitForTimeout(200);
  assert.equal((await guardado(p)).lastExport, undefined);
  await cerrar(p);
});

test("las novedades salen una vez a quien ya usaba la app, y a quien la estrena no", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  e.ventas = [ventaSuelta("a", "2026-11-10")];
  const p = await abrir(e, "2026-11-20T12:00:00", { novedades: true });
  await p.waitForSelector("#dlgNovedades[open]");
  assert.match(await texto(p, "#dlgNovedades"), /plus por responsabilidad, mes a mes/i);
  await p.click("#novOk");
  assert.ok(!(await p.locator("#dlgNovedades").isVisible()));
  await p.reload();
  await p.waitForTimeout(800);
  assert.ok(!(await p.locator("#dlgNovedades").isVisible()), "solo una vez");
  await cerrar(p);
  const q = await abrir({ ventas: [], overrides: {} }, "2026-11-20T12:00:00", { novedades: true });
  await q.waitForTimeout(800);
  assert.ok(!(await q.locator("#dlgNovedades").isVisible()), "a quien estrena la app no");
  assert.equal(await q.evaluate(() => localStorage.getItem("incentivos:novedades")), NOVEDADES);
  await cerrar(q);
});

/* ===== Fechas, volver a la app, versión nueva, meses cerrados y lo cobrado ===== */

const despertar = p => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test("en un mes pasado la venta nueva ya lleva fecha de ese mes", async () => {
  const p = await abrir({ ventas: [ventaSuelta("a", "2026-10-05")], overrides: {} }, "2026-11-20T12:00:00");
  assert.equal(await texto(p, "#dateChipTxt"), "Hoy");
  await p.click("#prevM");
  assert.match(await texto(p, "#dateChipTxt"), /31 oct/);
  await p.fill("#fAmount", "1210");
  await p.click("#btnSave");
  const nueva = (await guardado(p)).ventas.find(v => v.id !== "a");
  assert.equal(nueva.date, "2026-10-31");
  assert.match(await texto(p, "#monthTitle"), /Octubre/, "se queda en su mes");
  assert.match(await texto(p, "#dateChipTxt"), /31 oct/, "lista para la siguiente olvidada");
  await p.click("#nextM");
  assert.equal(await texto(p, "#dateChipTxt"), "Hoy");
  await cerrar(p);
});

test("al volver a la app otro día se pone al día, y si es otro mes pasa al mes nuevo", async () => {
  const p = await abrir({ ventas: [ventaSuelta("a", "2026-11-10")], overrides: {} }, "2026-11-30T22:00:00");
  assert.match(await texto(p, "#monthTitle"), /Noviembre/);
  await p.clock.setFixedTime(new Date("2026-12-01T09:00:00"));
  await despertar(p);
  assert.match(await texto(p, "#monthTitle"), /Diciembre/);
  assert.equal(await p.inputValue("#fDate"), "2026-12-01");
  assert.equal(await texto(p, "#dateChipTxt"), "Hoy");
  // Noviembre ya es un mes cerrado
  await p.click("#prevM");
  assert.match(await texto(p, "#cobradoTxt"), /Cuánto cobraste/);
  // Viendo un mes pasado, al volver otro día te quedas en él
  await p.clock.setFixedTime(new Date("2026-12-02T09:00:00"));
  await despertar(p);
  assert.match(await texto(p, "#monthTitle"), /Noviembre/);
  // Lo que estabas apuntando no se pierde
  await p.click("#nextM");
  await p.fill("#fAmount", "500");
  await p.clock.setFixedTime(new Date("2026-12-03T09:00:00"));
  await despertar(p);
  assert.equal(await p.inputValue("#fAmount"), "500");
  assert.equal(await p.inputValue("#fDate"), "2026-12-03");
  await cerrar(p);
});

test("si se publica una versión nueva, al volver a la app avisa para actualizar", async () => {
  const p = await abrir({ ventas: [ventaSuelta("a", "2026-11-10")], overrides: {} }, "2026-11-20T12:00:00");
  // La publicada es la misma: no avisa
  await p.clock.setFixedTime(new Date("2026-11-20T14:00:00"));
  await despertar(p);
  await p.waitForTimeout(300);
  assert.ok(await p.locator("#versionBar").isHidden());
  // La web cambia
  await p.route("**/index.html", async route => {
    const r = await route.fetch();
    const t = (await r.text()).replace('const NOVEDADES="', 'const NOVEDADES="x');
    await route.fulfill({ response: r, body: t });
  });
  // Antes de media hora no vuelve a mirar
  await p.clock.setFixedTime(new Date("2026-11-20T14:10:00"));
  await despertar(p);
  await p.waitForTimeout(300);
  assert.ok(await p.locator("#versionBar").isHidden());
  await p.clock.setFixedTime(new Date("2026-11-20T15:00:00"));
  await despertar(p);
  await p.waitForSelector("#versionBar:not([hidden])");
  await Promise.all([p.waitForEvent("load"), p.click("#btnActualizar")]);
  await p.waitForSelector("#totalIncentivo");
  assert.ok(await p.locator("#versionBar").isHidden());
  await cerrar(p);
});

test("un mes cerrado no da avisos de lo que vendrá y las fichas hablan en pasado", async () => {
  const ventas = [];
  for (let i = 0; i < 20; i++)
    ventas.push({ id: "v" + i, date: "2026-10-" + String(1 + i % 9).padStart(2, "0"), ts: i, amount: 2500, score: 20, care: i < 7, seguro: i < 9, items: [] });
  // El mismo mes, en curso: aviso, movimientos y margen
  const a = await abrir({ ventas, overrides: {} }, "2026-10-15T12:00:00");
  assert.ok(!(await a.locator("#tip").isHidden()));
  assert.ok(!(await a.locator("#levs").isHidden()));
  assert.match(await texto(a, "#hCare"), /próxima sin CARE/);
  await cerrar(a);
  // Ya cerrado
  const p = await abrir({ ventas, overrides: {} }, "2026-11-20T12:00:00");
  await p.click("#prevM");
  assert.ok(await p.locator("#tip").isHidden());
  assert.ok(await p.locator("#levs").isHidden());
  assert.match(await texto(p, "#hCare"), /Te quedaste a 2 CARE del × 1/);
  // 9 de 20 seguros es un 45 %: tramo alto
  assert.match(await texto(p, "#hSeg"), /Acabó en el tramo alto/);
  assert.match(await texto(p, "#hFact"), /Te quedaste a 5\.001 € del 0,175 %/);
  // 20 ventas de 20 puntos son 400: el × 2,5 empieza en 501
  assert.match(await texto(p, "#hScore"), /Te quedaste a 101 puntos del × 2,5/);
  await cerrar(p);
});

test("en un mes cerrado se apunta lo cobrado y se compara con lo calculado", async () => {
  const e = mesAMano("2026-10", 48000, 346, 48, 45);
  e.ventas = [ventaSuelta("a", "2026-10-10"), ventaSuelta("b", "2026-11-10")];
  const p = await abrir(e, "2026-11-20T12:00:00");
  assert.ok(await p.locator("#btnCobrado").isHidden(), "el mes en curso aún no se ha cobrado");
  await p.click("#prevM");
  assert.match(await texto(p, "#cobradoTxt"), /¿Cuánto cobraste\?/);
  await p.click("#btnCobrado");
  await p.fill("#cobInput", "220");
  assert.match(await texto(p, "#cobNota"), /calculó 225,00 €\. Cobraste 5,00 € menos\./);
  await p.click("#cobGuardar");
  assert.match(await texto(p, "#cobradoTxt"), /Cobraste 220,00 €, 5,00 € menos de lo que calculó la app \(225,00 €\)/);
  assert.equal(await texto(p, "#totalIncentivo"), "225,00 €", "no cambia el cálculo");
  assert.equal((await guardado(p)).overrides["2026-10"].cobrado, 220);
  assert.match(await texto(p, "#yearTotal"), /Total 2026: 220,00 € · 1 mes con lo cobrado, el resto estimado/);
  // La gráfica, vista desde noviembre, usa lo cobrado en octubre
  await p.click("#nextM");
  assert.match(await texto(p, "#trend .tcol.real"), /✓220 €/);
  await p.click("#prevM");
  // Si coincide, lo dice
  await p.click("#btnCobrado");
  await p.fill("#cobInput", "225");
  await p.click("#cobGuardar");
  assert.match(await texto(p, "#cobradoTxt"), /justo lo que calculó la app ✓/);
  // Vacío se quita
  await p.click("#btnCobrado");
  await p.fill("#cobInput", "");
  await p.click("#cobGuardar");
  assert.equal((await guardado(p)).overrides["2026-10"].cobrado, undefined);
  assert.match(await texto(p, "#cobradoTxt"), /¿Cuánto cobraste\?/);
  await cerrar(p);
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

test("en Safari con ventas, el aviso de instalar recuerda llevarse la copia; recién instalada, ofrece importarla", async () => {
  const p = await abrir({ ventas: [ventaSuelta("a", "2026-11-10")], overrides: {} }, "2026-11-20T12:00:00", { userAgent: IPHONE });
  assert.ok(!(await p.locator("#installTip").isHidden()));
  assert.match(await texto(p, "#installTip"), /la app instalada empieza vacía/);
  await cerrar(p);
  const q = await abrir({ ventas: [], overrides: {} }, "2026-11-20T12:00:00",
    { userAgent: IPHONE, init: () => Object.defineProperty(navigator, "standalone", { value: true }) });
  assert.ok(await q.locator("#installTip").isHidden(), "instalada no hace falta el aviso");
  await q.click("#btnLista");
  const [elegir] = await Promise.all([q.waitForEvent("filechooser"), q.click("#importarSafari")]);
  assert.ok(elegir);
  await cerrar(q);
});

test("la ficha de objetivos y tienda se abre también con el teclado", async () => {
  const p = await abrir(mesAMano("2026-11", 48000, 346, 48, 45), "2026-11-20T12:00:00");
  await p.focus("#tileP4");
  await p.keyboard.press("Enter");
  assert.ok(await p.locator("#dlgMeta").isVisible());
  await cerrar(p);
});

test("las novedades enseñan solo lo que aún no se había visto", async () => {
  const e = mesAMano("2026-11", 48000, 346, 48, 45);
  e.ventas = [ventaSuelta("a", "2026-11-10")];
  const p = await abrir(e, "2026-11-20T12:00:00", { novedades: true, init: () => { if (!sessionStorage.getItem("nov")) { localStorage.setItem("incentivos:novedades", "2026-11"); sessionStorage.setItem("nov", "1"); } } });
  await p.waitForSelector("#dlgNovedades[open]");
  assert.equal(await p.locator("#dlgNovedades .nov li:not([hidden])").count(), VERSIONES_NOV.filter(v => v > "2026-11").length);
  assert.equal(await p.locator('#dlgNovedades .nov li[data-v="2026-11"]:not([hidden])').count(), 0, "lo ya visto no sale");
  assert.match(await texto(p, "#dlgNovedades"), /Lo que cobraste/);
  await p.click("#novOk");
  assert.equal(await p.evaluate(() => localStorage.getItem("incentivos:novedades")), NOVEDADES);
  await cerrar(p);
});

/* ===== Recorrido completo, como un día de trabajo ===== */

test("recorrido completo: apuntar, buscar, editar, deshacer, objetivo, copia, borrar mes e importar", async () => {
  const p = await abrir(undefined, "2026-11-20T12:00:00", { acceptDownloads: true });
  assert.equal(await texto(p, "#totalIncentivo"), "0,00 €");
  // Una venta a mano con CARE: a facturación va sin IVA
  await p.fill("#fAmount", "1319"); await p.fill("#fScore", "20"); await p.click("#tCare");
  assert.match(await texto(p, "#fNeto"), /1\.090,08/);
  await p.click("#btnSave");
  let g = await guardado(p);
  assert.equal(g.ventas.length, 1);
  assert.ok(Math.abs(g.ventas[0].amount - 1090.08) < 0.001 && g.ventas[0].care);
  // Un producto del buscador
  await p.fill("#fBuscar", "phonecare");
  await p.waitForSelector("#fResults:not([hidden])");
  await p.click('#fResults [data-i="0"]');
  assert.ok(!(await p.locator("#fLineas").isHidden()));
  await p.click("#btnSave");
  // Un accesorio suelto
  await p.click("#segAcc"); await p.fill("#fAmount", "30"); await p.fill("#fScore", "3"); await p.click("#btnSave");
  g = await guardado(p);
  assert.equal(g.ventas.length, 3);
  // Un mes con más ventas para que haya incentivo
  await p.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("incentivos:v1"));
    for (let i = 0; i < 40; i++) s.ventas.push({ id: "x" + i, date: "2026-11-" + String(1 + i % 17).padStart(2, "0"), ts: i, amount: 1400, score: 12, care: i % 2 === 0, seguro: i % 5 < 2, items: [] });
    localStorage.setItem("incentivos:v1", JSON.stringify(s));
  });
  await p.reload();
  const t0 = await texto(p, "#totalIncentivo");
  assert.notEqual(t0, "0,00 €");
  // Editar una venta de la lista
  if (await p.locator("#salesList").isHidden()) await p.click("#btnLista");
  const ids = (await p.$$eval("[data-edit]", l => l.map(e => e.dataset.edit))).filter(i => i.startsWith("x"));
  await p.click('[data-edit="' + ids[0] + '"]');
  await p.fill("#fAmount", "12100");
  await p.click("#btnSave");
  const t1 = await texto(p, "#totalIncentivo");
  assert.notEqual(t1, t0);
  assert.equal((await guardado(p)).ventas.find(v => v.id === ids[0]).amount, 10000);
  // Borrar y deshacer
  await p.click('[data-del="' + ids[1] + '"]');
  if (await p.locator("#dlgAsk").isVisible()) await p.click("#askYes");
  assert.ok(!(await guardado(p)).ventas.some(v => v.id === ids[1]));
  await p.click("#toastBtn");
  assert.ok((await guardado(p)).ventas.some(v => v.id === ids[1]));
  assert.equal(await texto(p, "#totalIncentivo"), t1);
  // Objetivo del mes
  await p.click("#btnMeta");
  await p.fill("#metaInput", "90000");
  await p.click('#p4Tienda [data-v="1"]');
  await p.click("#metaGuardar");
  assert.match(await texto(p, "#metaTxt"), /Objetivo 90\.000 €/);
  const t2 = await texto(p, "#totalIncentivo");
  // Guardar copia (en el ordenador se descarga), borrar el mes e importarla
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#btnExport")]);
  const ruta = await dl.path();
  const copia = JSON.parse(fs.readFileSync(ruta, "utf8"));
  assert.equal(copia.ventas.length, 43);
  assert.equal(copia.overrides["2026-11"].p4.obj, 90000);
  await p.click("#btnWipe"); await p.click("#askYes");
  assert.equal(await texto(p, "#totalIncentivo"), "0,00 €");
  await p.setInputFiles("#fileImport", ruta);
  await p.click("#askYes");
  await p.waitForFunction(() => document.getElementById("toastMsg").textContent.includes("importada"));
  assert.equal(await texto(p, "#totalIncentivo"), t2);
  // Tema oscuro, que se queda al volver a abrir
  await p.click("#btnCfg"); await p.click('#cfgTema [data-tema="dark"]'); await p.click("#cfgSave");
  await p.reload();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), "dark");
  await cerrar(p);
});

test("el índice de la ayuda lleva a cada sección", async () => {
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  await p.click("#btnInfo");
  assert.equal(await p.locator("#dlgInfo .indice [data-ir]").count(), 25);
  // Cada botón lleva a una sección que existe
  const destinos = await p.$$eval("#dlgInfo .indice [data-ir]", l => l.map(b => !!document.getElementById(b.dataset.ir)));
  assert.ok(destinos.every(Boolean));
  await p.click('#dlgInfo [data-ir="ay-p4"]');
  await p.waitForTimeout(150);
  const dentro = await p.evaluate(() => {
    const h = document.getElementById("ay-p4").getBoundingClientRect(), d = document.querySelector("#dlgInfo .mbody").getBoundingClientRect();
    return h.top >= d.top - 1 && h.top < d.top + 60;
  });
  assert.ok(dentro, "la Parte 4 queda arriba del todo");
  assert.equal(await p.evaluate(() => location.hash), "", "no cambia la dirección de la página");
  await cerrar(p);
});

/* ===== Lo que te deja cada venta ===== */

// Lee la lista entera: importe, servicios y lo que deja cada venta
async function leerLista(p) {
  if (await p.locator("#salesList").isHidden()) await p.click("#btnLista");
  const mas = await p.$("#verMas");
  if (mas) await mas.click();
  return p.$$eval("#salesList .sale", l => l.map(x => {
    const t = x.innerText.replace(/[  ]/g, " ").replace(/\s+/g, " ");
    const num = s => parseFloat(s.replace(/\./g, "").replace(",", "."));
    return {
      importe: num(t.match(/^([\d.]+,\d\d) €/)[1]),
      care: /CARE/.test(t), seguro: /SEGURO/.test(t), libre: /LIBRE/.test(t),
      deja: num(t.match(/([\d.]+,\d\d) €\s*para ti/)[1])
    };
  }));
}
const ventaN = (i, amount, score, care, seguro, extra = {}) =>
  Object.assign({ id: "v" + i, date: "2026-11-" + String(1 + i % 18).padStart(2, "0"), ts: i, amount, score, care, seguro, items: [] }, extra);

test("lo que te deja cada venta es tu incentivo repartido: suma lo que cobras y los servicios dejan más", async () => {
  // El ejemplo de la ayuda: 40 ventas de 1.400 €, 18 con CARE y 13 de ellas también con seguro
  const ventas = [];
  for (let i = 0; i < 40; i++) ventas.push(ventaN(i, 1400, 12, i < 18, i < 13));
  const p = await abrir({ ventas, overrides: {} }, "2026-11-20T12:00:00");
  assert.equal(await texto(p, "#totalIncentivo"), "275,62 €");
  const filas = await leerLista(p);
  assert.equal(filas.length, 40);
  const deja = f => filas.filter(f).map(x => x.deja);
  assert.deepEqual([...new Set(deja(x => !x.care && !x.seguro))], [3.53]);
  assert.deepEqual([...new Set(deja(x => x.care && !x.seguro))], [7.42]);
  assert.deepEqual([...new Set(deja(x => x.care && x.seguro))], [12.37]);
  const suma = filas.reduce((a, x) => a + x.deja, 0);
  assert.ok(Math.abs(suma - 275.62) < 0.25, "suman el incentivo: " + suma);
  assert.match(await texto(p, ".lnota"), /Tus 275,62 € de incentivo, repartidos entre tus ventas/);
  await cerrar(p);
});

test("junto a un tramo no salen cifras absurdas: una funda deja céntimos, no el tramo entero", async () => {
  // 55.100 €: justo por encima del tramo de 55.000 €. Antes, la funda de 500 € "dejaba" 51 €
  const ventas = [];
  for (let i = 0; i < 39; i++) ventas.push(ventaN(i, 1400, 12, i < 20, i < 16));
  ventas.push(ventaN(99, 500, 3, false, false, { acc: true, note: "Funda" }));
  const p = await abrir({ ventas, overrides: {} }, "2026-11-20T12:00:00");
  const filas = await leerLista(p);
  const funda = filas.find(x => x.libre);
  assert.ok(funda.deja < 2, "la funda deja " + funda.deja);
  const una = f => filas.find(f).deja;
  const nada = una(x => !x.libre && !x.care && !x.seguro), care = una(x => x.care && !x.seguro), dos = una(x => x.care && x.seguro);
  assert.ok(nada < care && care < dos, [nada, care, dos].join(" < "));
  await cerrar(p);
});

test("por debajo del primer tramo todas dejan 0 y la lista explica por qué", async () => {
  const ventas = [];
  for (let i = 0; i < 10; i++) ventas.push(ventaN(i, 1500, 12, i < 5, i < 4));
  const p = await abrir({ ventas, overrides: {} }, "2026-11-20T12:00:00");
  const filas = await leerLista(p);
  assert.ok(filas.every(x => x.deja === 0));
  assert.match(await texto(p, ".lnota"), /Hasta 20\.000 € de facturación el incentivo es 0/);
  await cerrar(p);
});

test("lo que ponen las cifras escritas a mano y el plus se dicen aparte", async () => {
  const ventas = [];
  for (let i = 0; i < 40; i++) ventas.push(ventaN(i, 1400, 12, i < 18, i < 13));
  // La facturación del sistema es 70.000 €: 14.000 € más de lo apuntado
  const e = { ventas, overrides: { "2026-11": { fact: 70000, factBase: 56000, plus: 120 } } };
  const p = await abrir(e, "2026-11-20T12:00:00");
  const filas = await leerLista(p);
  const nota = await texto(p, ".lnota");
  assert.match(nota, /salen de las cifras escritas a mano/);
  assert.match(nota, /El plus va aparte/);
  const repartido = filas.reduce((a, x) => a + x.deja, 0);
  const aMano = parseFloat(nota.match(/\(([\d.]+,\d\d) € salen/)[1].replace(/\./g, "").replace(",", "."));
  const incentivo = parseFloat(nota.match(/Tus ([\d.]+,\d\d) € de incentivo/)[1].replace(/\./g, "").replace(",", "."));
  assert.ok(Math.abs(repartido + aMano - incentivo) < 0.25, [repartido, aMano, incentivo].join(" + "));
  await cerrar(p);
});

test("60 meses al azar: lo que deja cada venta suma el incentivo, nunca es negativo y las iguales dejan lo mismo", async () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  for (let m = 0; m < 60; m++) {
    const ventas = [];
    const n = ri(3, 70);
    for (let i = 0; i < n; i++) {
      const acc = rnd() < 0.12;
      // Importes de unas pocas clases, para que haya ventas iguales que comparar
      ventas.push(ventaN(i, [1400, 900, 2100, 59][ri(0, acc ? 3 : 2)], [12, 8, 20][ri(0, 2)], !acc && rnd() < 0.45, !acc && rnd() < 0.35, acc ? { acc: true } : {}));
    }
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ventas, overrides: {} })]);
    await p.reload();
    const filas = await leerLista(p);
    const total = parseFloat((await texto(p, "#totalIncentivo")).replace(/\./g, "").replace(",", "."));
    const suma = filas.reduce((a, x) => a + x.deja, 0);
    assert.ok(Math.abs(suma - total) <= 0.005 * filas.length + 0.005, "mes " + m + ": suman " + suma + " y el incentivo es " + total);
    assert.ok(filas.every(x => x.deja >= 0), "mes " + m + ": ninguna negativa");
    // Ventas iguales (mismo importe, score y servicios) dejan lo mismo
    const iguales = new Map();
    ventas.forEach((v, i) => { const k = [v.amount, v.score, v.care, v.seguro, !!v.acc].join(); (iguales.get(k) || iguales.set(k, []).get(k)).push(v.id); });
    const dejaDe = await p.$$eval("#salesList .sale", l => l.map(x => x.querySelector("[data-edit]").dataset.edit + "|" + x.querySelector(".apo").firstChild.textContent));
    const mapa = new Map(dejaDe.map(s => s.split("|")));
    iguales.forEach(ids => assert.equal(new Set(ids.map(id => mapa.get(id))).size, 1, "mes " + m + ": ventas iguales, cifras iguales"));
  }
  await cerrar(p);
});

/* ===== Ventas que te bajan el incentivo ===== */

// El mes de la ayuda sin IVA, para que el importe tecleado sea el que cuenta
function mesAyuda() {
  const ventas = [];
  for (let i = 0; i < 40; i++) ventas.push(ventaN(i, 1400, 12, i < 18, i < 13));
  return { ventas, overrides: {}, iva: 0 };
}
const efecto = async p => (await p.locator("#fEfecto").isHidden()) ? null : texto(p, "#fEfecto");

test("si la venta que apuntas te baja el incentivo, el formulario dice cuánto y lo que daría con el servicio", async () => {
  // 40 ventas: CARE en el 45 % justo (18/40) y seguros en el 32,5 % (13/40)
  const p = await abrir(mesAyuda(), "2026-11-20T12:00:00");
  assert.equal(await texto(p, "#totalIncentivo"), "275,62 €");
  assert.equal(await efecto(p), null);
  await p.fill("#fAmount", "1400");
  await p.fill("#fScore", "12");
  // Sin nada: 18/41 = 43,9 % de CARE (× 1) y 13/41 = 31,7 % de seguros (× 0,75) → 169,50 €
  let t = await efecto(p);
  assert.match(t, /Esta venta te baja 106,12 €/);
  assert.match(t, /El CARE baja a × 1 \(43,9 %\) y los seguros a × 0,75 \(31,7 %\)/);
  assert.match(t, /Con CARE y seguro te sumaría 6,89 €/);
  // Con CARE solo bajan los seguros
  await p.click("#tCare");
  t = await efecto(p);
  assert.match(t, /Esta venta te baja 63,74 €/);
  assert.match(t, /Los seguros bajan a × 0,75 \(31,7 %\)\. Con seguro te sumaría 6,89 €/);
  assert.doesNotMatch(t, /CARE baja/);
  // Con los dos ya no baja: no hay aviso
  await p.click("#tSeg");
  assert.equal(await efecto(p), null);
  // Un suelto no divide en el porcentaje: nunca baja
  await p.click("#segAcc");
  assert.equal(await efecto(p), null);
  await p.click("#segVenta");
  assert.match(await efecto(p), /te baja 106,12 €/);
  // Al guardarla, el aviso dice lo que has perdido y el total baja eso mismo
  await p.click("#btnSave");
  assert.match(await texto(p, "#toastMsg"), /bajan a × 1 y × 0,75 \(−106,12 €\)/);
  assert.equal(await texto(p, "#totalIncentivo"), "169,50 €");
  assert.equal(await efecto(p), null, "el formulario queda limpio");
  await cerrar(p);
});

test("el aviso de arriba cuenta lo que bajan CARE y seguros juntos, igual que el formulario", async () => {
  // Los dos están al límite: la próxima sin ninguno baja los dos y se pierde
  // lo mismo que dice el formulario con una venta como las demás
  const p = await abrir(mesAyuda(), "2026-11-20T12:00:00");
  assert.match(await texto(p, "#tip"), /la próxima unidad sin CARE ni seguro te baja a × 1 y × 0,75: pierdes 106,12 €/);
  await cerrar(p);
  // Si solo uno está al límite, se dice solo ese
  const q = await abrir(mesDeVentas(7, 9, 20));
  assert.match(await texto(q, "#tip"), /la próxima unidad sin CARE te baja a × 0,25 y pierdes/);
  assert.doesNotMatch(await texto(q, "#tip"), /seguro/);
  await cerrar(q);
});

test("al editar no sale el aviso del formulario, pero al guardar se dice lo que baja", async () => {
  const p = await abrir(mesAyuda(), "2026-11-20T12:00:00");
  await p.click("#btnLista");
  const mas = await p.$("#verMas");
  if (mas) await mas.click();
  // v14 lleva CARE y no seguro: sin él, 17/40 = 42,5 % de CARE → × 1 → 220,50 €
  await p.click('[data-edit="v14"]');
  await p.click("#tCare");
  assert.equal(await efecto(p), null);
  await p.click("#btnSave");
  assert.match(await texto(p, "#toastMsg"), /El attach de CARE baja a × 1 \(−55,12 €\)/);
  assert.equal(await texto(p, "#totalIncentivo"), "220,50 €");
  await cerrar(p);
});

test("50 ventas al azar junto a los tramos: lo que dice el formulario es lo que baja el total al guardar", async () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const num = s => parseFloat(s.replace(/\./g, "").replace(",", "."));
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  let avisos = 0;
  for (let k = 0; k < 50; k++) {
    // Meses en el límite justo de un tramo de CARE y de uno de seguros, o al azar
    const n = ri(12, 60);
    const care = rnd() < 0.7 ? Math.ceil(n * [35, 40, 45][ri(0, 2)] / 100) : ri(0, n);
    const seg = rnd() < 0.7 ? Math.ceil(n * [30, 32, 38][ri(0, 2)] / 100) : ri(0, n);
    const ventas = [];
    for (let i = 0; i < n; i++) ventas.push(ventaN(i, [1400, 900, 2100][ri(0, 2)], [12, 8, 20][ri(0, 2)], i < care, i >= n - seg));
    await p.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.removeItem("incentivos:draft"); }, [KEY, JSON.stringify({ ventas, overrides: {} })]);
    await p.reload();
    const antes = num(await texto(p, "#totalIncentivo"));
    // Con IVA, como viene la app: el formulario cuenta lo mismo que se guardará
    await p.fill("#fAmount", String([1400, 300, 2100, 59][ri(0, 3)]));
    await p.fill("#fScore", String(ri(0, 25)));
    if (rnd() < 0.3) await p.click("#tCare");
    if (rnd() < 0.3) await p.click("#tSeg");
    const t = await efecto(p);
    await p.click("#btnSave");
    const despues = num(await texto(p, "#totalIncentivo"));
    if (t) {
      avisos++;
      const baja = num(t.match(/te baja ([\d.]+,\d\d) €/)[1]);
      assert.ok(Math.abs(antes - despues - baja) < 0.005, k + ": dice " + baja + " y baja " + (antes - despues));
      const sumaria = t.match(/te sumaría ([\d.]+,\d\d) €/);
      if (sumaria) assert.ok(num(sumaria[1]) > 0);
    } else {
      assert.ok(despues >= antes - 0.005, k + ": no avisó y bajó de " + antes + " a " + despues);
    }
  }
  assert.ok(avisos >= 10, "salieron " + avisos + " avisos");
  await cerrar(p);
});

/* ===== Tu nómina ===== */

// Las filas del desglose, una por línea
const desglose = async p => blanco(await p.$$eval("#nomTabla tr", l => l.map(r => r.innerText.replace(/\s+/g, " ").trim()).join("\n")));
const nomina = async p => texto(p, "#vNom");
const NOM = c => Object.assign({ v: 2, fijo: 0, irpf: 0, cc: null, des: null, temporal: 0, meses: [], paga: null, seguro: 0, desfase: 0, meta: null }, c);

// La nómina hecha aparte, en céntimos enteros, para comprobar la de la app:
// cada línea se redondea al céntimo (la mitad, hacia arriba), la prorrata es
// lo de las pagas entre doce, el seguro cotiza y no lleva IRPF, y en el mes de
// la paga la base no sube. Los porcentajes de la ley: 4,70 % + MEI del año, y
// 1,65 % (1,70 % temporal).
const MEI = { 2023: 10, 2024: 12, 2025: 13, 2026: 15, 2027: 17, 2028: 18 };
function nominaRef(cfg, inc, y, mes, X = { otros: 0, desc: 0 }) {
  const C = v => Math.round(v * 100);
  const tcc = cfg.cc != null ? C(cfg.cc) : 470 + (y < 2023 ? 0 : y >= 2029 ? 20 : MEI[y]);
  const tdes = cfg.des != null ? C(cfg.des) : (cfg.temporal ? 170 : 165);
  const pc = (base, t) => Math.floor((base * t + 5000) / 10000);
  const imp = C(cfg.paga || cfg.fijo), n = cfg.meses.length;
  const paga = cfg.meses.includes(mes) ? imp : 0;
  const prorr = n ? Math.floor((imp * n + 6) / 12) : 0;
  const fijo = C(cfg.fijo), seg = C(cfg.seguro || 0), otros = C(X.otros), desc = C(X.desc), i = C(inc);
  const bruto = fijo + paga + i + seg + otros, base = fijo + i + seg + otros + prorr;
  const deducir = pc(base, tcc) + pc(base, tdes) + pc(bruto - seg, C(cfg.irpf)) + seg + desc;
  return { bruto: bruto / 100, deducir: deducir / 100, liquido: (bruto - deducir) / 100 };
}
const euros = s => parseFloat(s.replace(/\./g, "").replace(",", "."));

test("la nómina: fijo más incentivo, menos las dos líneas de Seguridad Social y el IRPF", async () => {
  const p = await abrir(mesAyuda(), "2026-11-20T12:00:00");
  // Sin datos, la ficha invita a ponerlos
  assert.match(await texto(p, "#tileNom"), /Calcula tu nómina/);
  assert.ok(await p.locator("#vNom").isHidden());
  await p.click("#tileNom");
  await p.fill("#nomFijo", "1100");
  await p.fill("#nomIrpf", "10");
  // Sin porcentajes escritos van los de la ley de 2026
  assert.equal(await p.getAttribute("#nomCc", "placeholder"), "4,85");
  assert.equal(await p.getAttribute("#nomDes", "placeholder"), "1,65");
  // 1.100 + 275,62 = 1.375,62 → 4,85 % = 66,72 · 1,65 % = 22,70 · 10 % = 137,56
  const t = await desglose(p);
  assert.match(t, /Sueldo fijo 1\.100,00 €/);
  assert.match(t, /Incentivo de noviembre lo que calcula la app 275,62 €/);
  assert.match(t, /Total devengado 1\.375,62 €/);
  assert.match(t, /Contingencias comunes \(4,85 %\) base 1\.375,62 € −66,72 €/);
  assert.match(t, /Desempleo y formación \(1,65 %\) −22,70 €/);
  assert.match(t, /IRPF \(10 %\) −137,56 €/);
  assert.match(t, /Total a deducir −226,98 €/);
  assert.match(t, /Líquido a percibir 1\.148,64 €/);
  await p.click("#nomGuardar");
  assert.equal(await nomina(p), "1.148,64 € neto");
  const h = await texto(p, "#hNom");
  assert.match(h, /Devengado 1\.375,62 € − a deducir 226,98 €/);
  assert.match(h, /Incentivo de noviembre: 275,62 €/);
  // Es el mes en curso: también a cuánto llegaría a este ritmo
  assert.match(h, /A este ritmo, a fin de mes: ~[\d.]+ €/);
  assert.deepEqual((await guardado(p)).nomina, { "2026-11": NOM({ fijo: 1100, irpf: 10 }) });
  // La nómina va con el incentivo: una venta más la cambia
  await p.fill("#fAmount", "1400"); await p.fill("#fScore", "12");
  await p.click("#tCare"); await p.click("#tSeg");
  await p.click("#btnSave");
  assert.notEqual(await nomina(p), "1.148,64 € neto");
  await cerrar(p);
});

test("con las pagas extra aparte cotiza su parte cada mes y en diciembre suma la paga, que solo lleva IRPF", async () => {
  // Guardada como las primeras versiones: "extras" 7 = julio y diciembre, y los porcentajes de 2026
  const nomina0 = { "2026-10": { fijo: 1000, irpf: 9.5, cc: 4.85, des: 1.65, extras: 7, paga: 800, seguro: 0.5, desfase: 0 } };
  const e = { ventas: [], overrides: { "2026-10": { cobrado: 200 }, "2026-12": { cobrado: 200 } }, nomina: nomina0 };
  const p = await abrir(e, "2027-01-15T12:00:00");
  await p.click("#prevM");
  // Diciembre: 1.000 + 800 de paga + 200 + 0,50 de seguro = 2.000,50 devengados.
  // La base es la de siempre: 1.000 + 200 + 0,50 + 133,33 (1.600 € de pagas entre 12)
  assert.equal(await nomina(p), "1.723,30 € neto");
  await p.click("#tileNom");
  const t = await desglose(p);
  assert.match(t, /Paga extra de diciembre 800,00 €/);
  assert.match(t, /Incentivo de diciembre lo que cobraste 200,00 €/);
  assert.match(t, /Seguro 0,50 €/);
  assert.match(t, /Total devengado 2\.000,50 €/);
  assert.match(t, /Contingencias comunes \(4,85 %\) base 1\.333,83 €, con 133,33 € de las pagas extra −64,69 €/);
  assert.match(t, /Desempleo y formación \(1,65 %\) −22,01 €/);
  assert.match(t, /IRPF \(9,5 %\) sobre 2\.000,00 € −190,00 €/);
  assert.match(t, /Seguro dto\. −0,50 €/);
  assert.match(t, /Total a deducir −277,20 €/);
  assert.match(t, /Líquido a percibir 1\.723,30 €/);
  // Lo de antes se lee con la forma de ahora: julio y diciembre marcados
  assert.deepEqual(await p.$$eval("#nomMeses button.on", l => l.map(b => b.textContent)), ["jul", "dic"]);
  await p.click("#nomCancelar");
  // Noviembre, sin paga ni incentivo: 1.000,50 → 54,99 + 18,71 + 95 + 0,50
  await p.click("#prevM");
  assert.equal(await nomina(p), "831,30 € neto");
  // Octubre: 1.200,50 → 64,69 + 22,01 + 114 + 0,50
  await p.click("#prevM");
  assert.equal(await nomina(p), "999,30 € neto");
  await cerrar(p);
});

test("se guarda desde el mes: los siguientes lo usan, cambiarlo después no toca los de antes y en enero sube el MEI", async () => {
  const p = await abrir({ ventas: [], overrides: {} }, "2027-01-15T12:00:00");
  for (let i = 0; i < 3; i++) await p.click("#prevM");
  assert.equal(await texto(p, "#monthTitle"), "Octubre de 2026");
  await p.click("#tileNom");
  await p.fill("#nomFijo", "1000"); await p.fill("#nomIrpf", "10");
  await p.click("#nomGuardar");
  // 1.000 → 48,50 + 16,50 + 100 = 165 → 835
  assert.equal(await nomina(p), "835,00 € neto");
  await p.click("#nextM");
  assert.equal(await nomina(p), "835,00 € neto");
  // Guardar lo mismo en noviembre no lo apunta otra vez
  await p.click("#tileNom"); await p.click("#nomGuardar");
  assert.deepEqual(Object.keys((await guardado(p)).nomina), ["2026-10"]);
  // En diciembre sube el IRPF: diciembre y enero cambian, octubre y noviembre no
  await p.click("#nextM");
  await p.click("#tileNom"); await p.fill("#nomIrpf", "12"); await p.click("#nomGuardar");
  assert.equal(await nomina(p), "815,00 € neto");
  // En enero de 2027 el MEI pasa del 0,15 al 0,17 %: contingencias comunes al 4,87 % → 48,70
  await p.click("#nextM");
  assert.equal(await nomina(p), "814,80 € neto");
  await p.click("#tileNom");
  assert.match(await desglose(p), /Contingencias comunes \(4,87 %\) base 1\.000,00 € −48,70 €/);
  await p.click("#nomCancelar");
  await p.click("#prevM"); await p.click("#prevM");
  assert.equal(await nomina(p), "835,00 € neto");
  await p.click("#prevM");
  assert.equal(await nomina(p), "835,00 € neto");
  assert.deepEqual(Object.keys((await guardado(p)).nomina).sort(), ["2026-10", "2026-12"]);
  await cerrar(p);
});

test("contrato temporal, tres pagas y lo que solo pasa un mes", async () => {
  const e = { ventas: [], overrides: { "2027-07": { cobrado: 250 } } };
  const p = await abrir(e, "2027-08-10T12:00:00");
  await p.click("#prevM");
  await p.click("#tileNom");
  await p.fill("#nomFijo", "1200"); await p.fill("#nomIrpf", "12");
  await p.click('#nomContrato [data-v="1"]');
  assert.equal(await p.getAttribute("#nomDes", "placeholder"), "1,7");
  await p.click('#nomPagas [data-v="1"]');
  // Vienen julio y diciembre; se añade marzo
  await p.click('#nomMeses [data-m="3"]');
  await p.fill("#nomPaga", "900");
  await p.fill("#nomOtros", "60"); await p.fill("#nomDesc", "100");
  // Julio: 1.200 + 900 + 250 + 60 = 2.410. Base: 1.200 + 250 + 60 + 225 (3 × 900 / 12) = 1.735
  // 4,87 % = 84,49 · 1,70 % = 29,50 (29,495, la mitad sube) · 12 % = 289,20 · anticipo 100
  const t = await desglose(p);
  assert.match(t, /Paga extra de julio 900,00 €/);
  assert.match(t, /Otros conceptos 60,00 €/);
  assert.match(t, /Total devengado 2\.410,00 €/);
  assert.match(t, /Contingencias comunes \(4,87 %\) base 1\.735,00 €, con 225,00 € de las pagas extra −84,49 €/);
  assert.match(t, /Desempleo y formación \(1,7 %\) −29,50 €/);
  assert.match(t, /IRPF \(12 %\) −289,20 €/);
  assert.match(t, /Otros descuentos −100,00 €/);
  assert.match(t, /Líquido a percibir 1\.906,81 €/);
  await p.click("#nomGuardar");
  assert.equal(await nomina(p), "1.906,81 € neto");
  const g = await guardado(p);
  assert.deepEqual(g.nomina, { "2027-07": NOM({ fijo: 1200, irpf: 12, temporal: 1, meses: [3, 7, 12], paga: 900 }) });
  assert.deepEqual(g.overrides["2027-07"].nom, { otros: 60, desc: 100 });
  // Agosto: sin paga y sin lo de julio. 1.200 → base 1.425 → 69,40 + 24,23 + 144 = 237,63
  await p.click("#nextM");
  assert.equal(await nomina(p), "962,37 € neto");
  // Borrar el mes no se lleva lo de la nómina de ese mes
  await p.click("#prevM");
  assert.match(await texto(p, "#tileNom"), /1\.906,81 €/);
  await cerrar(p);
});

test("los porcentajes escritos a mano mandan sobre los de la ley", async () => {
  const e = { ventas: [], overrides: { "2026-10": { cobrado: 0 } }, nomina: { "2026-10": NOM({ fijo: 1000, irpf: 0, cc: 4.7, des: 1.55 }) } };
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.click("#prevM");
  // 1.000 → 47 + 15,50, sin IRPF
  assert.equal(await nomina(p), "937,50 € neto");
  await p.click("#tileNom");
  assert.equal(await p.inputValue("#nomCc"), "4,7");
  assert.match(await desglose(p), /Contingencias comunes \(4,7 %\)[\s\S]*Desempleo y formación \(1,55 %\)/);
  // Vaciarlos vuelve a la ley
  await p.fill("#nomCc", ""); await p.fill("#nomDes", "");
  assert.match(await desglose(p), /Líquido a percibir 935,00 €/);
  await cerrar(p);
});

test("si el incentivo se cobra al mes siguiente, la nómina de noviembre lleva el de octubre", async () => {
  const e = mesAyuda();
  e.overrides["2026-10"] = { cobrado: 300 };
  const p = await abrir(e, "2026-11-20T12:00:00");
  await p.click("#tileNom");
  await p.fill("#nomFijo", "1100"); await p.fill("#nomIrpf", "10");
  assert.equal(await texto(p, '#nomDesfase [data-v="1"]'), "El de octubre");
  await p.click('#nomDesfase [data-v="1"]');
  // El ejemplo de la ayuda: 1.100 + 300 = 1.400 → 67,90 + 23,10 + 140 = 1.169
  assert.match(await desglose(p), /Incentivo de octubre lo que cobraste 300,00 €/);
  await p.click("#nomGuardar");
  assert.equal(await nomina(p), "1.169,00 € neto");
  assert.match(await texto(p, "#hNom"), /Incentivo de octubre: 300 €, el cobrado/);
  await cerrar(p);
});

test("la nómina viaja en la copia, y quitarla se puede deshacer", async () => {
  const p = await abrir(mesAyuda(), "2026-11-20T12:00:00");
  const copia = Object.assign(mesAyuda(), {
    nomina: { "2026-11": { fijo: 1100, irpf: 10 }, "basura": { fijo: 5 }, "2026-12": { fijo: -3 } }
  });
  await p.setInputFiles("#fileImport", { name: "c.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(copia)) });
  await p.click("#askYes");
  assert.equal(await nomina(p), "1.148,64 € neto");
  // Lo que no es una nómina válida se queda fuera; lo que falta, por defecto
  assert.deepEqual((await guardado(p)).nomina, { "2026-11": NOM({ fijo: 1100, irpf: 10 }) });
  // Sin sueldo fijo se quita entera, con Deshacer
  await p.click("#tileNom"); await p.fill("#nomFijo", ""); await p.click("#nomGuardar");
  assert.match(await texto(p, "#tileNom"), /Calcula tu nómina/);
  assert.equal((await guardado(p)).nomina, undefined);
  await p.click("#toastBtn");
  assert.equal(await nomina(p), "1.148,64 € neto");
  await cerrar(p);
});

test("120 nóminas al azar, de 2021 a 2030: igual que la calculadora aparte, al céntimo", async () => {
  let seed = 2026;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const cts = (a, b) => ri(a * 100, b * 100) / 100;
  // Un mes con su propia nómina: sueldos, IRPF, contratos, pagas y descuentos distintos
  const casos = [], nominas = {}, overrides = {};
  for (let i = 0; i < 120; i++) {
    const y = 2021 + Math.floor(i / 12), mes = 1 + i % 12, mk = y + "-" + String(mes).padStart(2, "0");
    const pagas = rnd() < 0.5 ? [] : [...new Set(Array.from({ length: ri(1, 4) }, () => ri(1, 12)))].sort((a, b) => a - b);
    const cfg = NOM({
      fijo: cts(400, 2600), irpf: rnd() < 0.1 ? 0 : cts(1, 30), temporal: rnd() < 0.3 ? 1 : 0,
      cc: rnd() < 0.15 ? cts(4, 5) : null, des: rnd() < 0.15 ? cts(1, 2) : null,
      meses: pagas, paga: pagas.length && rnd() < 0.6 ? cts(300, 2000) : null,
      seguro: rnd() < 0.4 ? cts(0, 30) : 0, desfase: rnd() < 0.3 ? 1 : 0
    });
    const X = { otros: rnd() < 0.25 ? cts(1, 400) : 0, desc: rnd() < 0.2 ? cts(1, 300) : 0 };
    nominas[mk] = cfg;
    overrides[mk] = { cobrado: rnd() < 0.15 ? 0 : cts(0, 1500) };
    if (X.otros || X.desc) overrides[mk].nom = X;
    casos.push({ y, mes, mk, cfg, X });
  }
  const p = await abrir({ ventas: [], overrides, nomina: nominas }, "2030-12-15T12:00:00");
  for (let i = casos.length - 1; i >= 0; i--) {
    const { y, mes, cfg, X } = casos[i];
    // El incentivo que va en esta nómina: el de este mes o el del anterior
    const prev = i > 0 ? overrides[casos[i - 1].mk].cobrado : 0;
    const inc = cfg.desfase ? prev : overrides[casos[i].mk].cobrado;
    const ref = nominaRef(cfg, inc, y, mes, X);
    const h = await texto(p, "#hNom"), v = await nomina(p);
    const m = h.match(/Devengado ([\d.]+,\d\d) € − a deducir ([\d.]+,\d\d) €/);
    const dice = { bruto: euros(m[1]), deducir: euros(m[2]), liquido: euros(v.match(/(-?[\d.]+,\d\d) €/)[1]) };
    assert.deepEqual(dice, ref, casos[i].mk + " " + JSON.stringify(cfg) + " " + JSON.stringify(X) + " incentivo " + inc);
    if (i) await p.click("#prevM");
  }
  await cerrar(p);
});

/* ===== Que no se pierdan los datos ===== */

// Una venta apuntada ese día (la hora cuenta para saber si está en una copia)
const ventaEn = (i, date, extra = {}) =>
  Object.assign({ id: "c" + i, date, ts: Date.parse(date + "T12:00:00") + i, amount: 1000, score: 10, care: false, seguro: false, items: [] }, extra);

test("el aviso de copia sale cuando hay algo que perder, y ✕ lo deja hasta mañana", async () => {
  const semana = n => Array.from({ length: n }, (_, i) => ventaEn(i, "2026-11-" + String(15 + i % 5).padStart(2, "0")));
  // Nunca una copia y 4 ventas de esta semana: aún no hay aviso, pero abajo se dice
  let p = await abrir({ ventas: semana(4), overrides: {} }, "2026-11-20T12:00:00");
  assert.ok(await p.locator("#copiaBar").isHidden());
  assert.match(await texto(p, "#copiaInfo"), /Aún no has guardado ninguna copia/);
  await cerrar(p);
  // Con 5, sí
  p = await abrir({ ventas: semana(5), overrides: {} }, "2026-11-20T12:00:00");
  assert.match(await texto(p, "#copiaBar"), /Aún no has guardado ninguna copia de tus ventas/);
  // ✕: hasta mañana
  await p.click("#cerrarCopiaBar");
  assert.ok(await p.locator("#copiaBar").isHidden());
  await p.reload();
  assert.ok(await p.locator("#copiaBar").isHidden());
  await p.clock.setFixedTime(new Date("2026-11-21T12:00:00"));
  await p.reload();
  assert.ok(!(await p.locator("#copiaBar").isHidden()));
  await cerrar(p);
});

test("la copia avisa al acabar el mes, con 30 ventas sin copia o a las dos semanas", async () => {
  const hecha = { lastExport: "2026-11-10", lastExportTs: Date.parse("2026-11-10T20:00:00") };
  const v30 = Array.from({ length: 30 }, (_, i) => ventaEn(i, "2026-11-12"));
  let p = await abrir(Object.assign({ ventas: v30, overrides: {} }, hecha), "2026-11-13T12:00:00");
  assert.match(await texto(p, "#copiaBar"), /Tienes 30 ventas sin copia/);
  assert.match(await texto(p, "#copiaInfo"), /Última copia: 10 de noviembre · 30 ventas nuevas desde entonces/);
  await cerrar(p);
  // Con 29 y una copia de hace tres días, nada
  p = await abrir(Object.assign({ ventas: v30.slice(1), overrides: {} }, hecha), "2026-11-13T12:00:00");
  assert.ok(await p.locator("#copiaBar").isHidden());
  await cerrar(p);
  // Una venta nueva y una copia de hace más de dos semanas
  p = await abrir(Object.assign({ ventas: [ventaEn(1, "2026-11-12")], overrides: {} }, hecha), "2026-11-26T12:00:00");
  assert.match(await texto(p, "#copiaBar"), /Hace 15 días de tu última copia/);
  await cerrar(p);
  // Las ventas de antes de la copia ya están en ella
  p = await abrir(Object.assign({ ventas: [ventaEn(1, "2026-11-08")], overrides: {} }, hecha), "2026-11-26T12:00:00");
  assert.ok(await p.locator("#copiaBar").isHidden());
  assert.match(await texto(p, "#copiaInfo"), /está todo a salvo ✓/);
  await cerrar(p);
  // Al empezar diciembre, noviembre tiene una venta que no está en ninguna copia
  p = await abrir(Object.assign({ ventas: [ventaEn(1, "2026-11-12")], overrides: {} }, hecha), "2026-12-01T12:00:00");
  assert.match(await texto(p, "#copiaBar"), /Noviembre ya está cerrado: guarda la copia del mes/);
  await cerrar(p);
});

test("al guardar la copia se quita el aviso y abajo dice que está todo a salvo", async () => {
  const ventas = Array.from({ length: 6 }, (_, i) => ventaEn(i, "2026-11-18"));
  const p = await abrir({ ventas, overrides: {} }, "2026-11-20T12:00:00");
  await p.evaluate(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
  await p.click("#btnCopiaBar");
  await p.waitForFunction(() => document.getElementById("copiaBar").hidden);
  assert.match(await texto(p, "#copiaInfo"), /Última copia: 20 de noviembre · está todo a salvo ✓/);
  assert.equal((await guardado(p)).lastExportTs, Date.parse("2026-11-20T12:00:00"));
  // Un rato después, una venta más: esa ya no está en la copia
  await p.clock.setFixedTime(new Date("2026-11-20T12:05:00"));
  await p.fill("#fAmount", "100"); await p.click("#btnSave");
  assert.match(await texto(p, "#copiaInfo"), /1 venta nueva desde entonces/);
  await cerrar(p);
});

test("pide al navegador que no borre los datos en cuanto hay ventas", async () => {
  const espia = () => {
    window.__persist = 0;
    if (navigator.storage) { navigator.storage.persisted = async () => false; navigator.storage.persist = async () => { window.__persist++; return true; }; }
  };
  let p = await abrir({ ventas: [], overrides: {} }, "2026-11-20T12:00:00", { init: espia });
  await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => window.__persist), 0, "sin ventas no hay nada que proteger");
  await p.fill("#fAmount", "100"); await p.click("#btnSave");
  await p.waitForFunction(() => window.__persist === 1);
  // Una vez por sesión
  await p.fill("#fAmount", "100"); await p.click("#btnSave");
  await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => window.__persist), 1);
  await cerrar(p);
  // Con ventas guardadas, al abrir
  p = await abrir({ ventas: [ventaEn(1, "2026-11-18")], overrides: {} }, "2026-11-20T12:00:00", { init: espia });
  await p.waitForFunction(() => window.__persist === 1);
  await cerrar(p);
});

/* ===== ¿Ya tienes la nómina? ===== */

test("cuando llega la nómina, el mes en curso pregunta lo cobrado del último mes", async () => {
  const ventas = [ventaEn(1, "2026-10-12"), ventaEn(2, "2026-11-02")];
  const p = await abrir({ ventas, overrides: {} }, "2026-11-03T12:00:00");
  assert.match(await texto(p, "#avisoCobro"), /¿Ya tienes la nómina de octubre\? Apunta el incentivo que cobraste/);
  await p.click("#btnAvisoCobro");
  assert.match(await texto(p, "#cobMes"), /Incentivo de octubre de 2026/);
  await p.fill("#cobInput", "180");
  await p.click("#cobGuardar");
  // Apuntado en octubre sin salir de noviembre
  assert.equal(await texto(p, "#monthTitle"), "Noviembre de 2026");
  assert.ok(await p.locator("#avisoCobro").isHidden());
  assert.equal((await guardado(p)).overrides["2026-10"].cobrado, 180);
  // En otro mes no sale
  await p.click("#prevM");
  assert.ok(await p.locator("#avisoCobro").isHidden());
  await cerrar(p);
});

test("¿Ya tienes la nómina?: hasta el día 15, ✕ deja de preguntar y con el incentivo al mes siguiente pregunta el de antes", async () => {
  const ventas = [ventaEn(1, "2026-10-12"), ventaEn(2, "2026-11-02")];
  let p = await abrir({ ventas, overrides: {} }, "2026-11-16T12:00:00");
  assert.ok(await p.locator("#avisoCobro").isHidden(), "el 16 ya no pregunta");
  await cerrar(p);
  p = await abrir({ ventas, overrides: {} }, "2026-11-05T12:00:00");
  await p.click("#cerrarAvisoCobro");
  assert.ok(await p.locator("#avisoCobro").isHidden());
  await p.reload();
  assert.ok(await p.locator("#avisoCobro").isHidden(), "✕ deja de preguntar por octubre");
  await cerrar(p);
  // El último día del mes ya puede haber llegado la nómina de ese mes
  p = await abrir({ ventas, overrides: {} }, "2026-11-30T12:00:00");
  assert.match(await texto(p, "#avisoCobro"), /¿Ya tienes la nómina de noviembre\? Apunta el incentivo que cobraste/);
  await cerrar(p);
  // Con el incentivo al mes siguiente, la nómina de noviembre lleva el de octubre
  p = await abrir({ ventas, overrides: {}, nomina: { "2026-10": NOM({ fijo: 1000, desfase: 1 }) } }, "2026-12-02T12:00:00");
  assert.match(await texto(p, "#avisoCobro"), /¿Ya tienes la nómina de noviembre\? Apunta el incentivo de octubre que cobraste/);
  await cerrar(p);
});

/* ===== Meta de nómina ===== */

test("la meta de nómina: lo que te falta facturar, y facturándolo se cumple", async () => {
  // Noviembre con cifras a mano: 40.000 €, 300 de score, 45 % de CARE y 38 % de seguros
  const mes = (fact, score) => mesAMano("2026-11", fact, score, 45, 38, 100,
    { nomina: { "2026-11": NOM({ fijo: 1100, irpf: 10, meta: 1300 }) } });
  let p = await abrir(mes(40000, 300), "2026-11-20T12:00:00");
  const h = await texto(p, "#hNom");
  // A su ritmo no le da: le dice lo que tendría que facturar cada día que queda
  const m = h.match(/Para cobrar 1\.300 €: te faltan ([\d.]+) € de facturación, ([\d.]+ €\/día los \d+ días que quedan|un día a tu ritmo|unos \d+ días a tu ritmo)/);
  assert.ok(m, h);
  const falta = parseInt(m[1].replace(/\./g, ""), 10);
  // En el diálogo se ve lo mismo, y cambia al cambiar la meta antes de guardar
  await p.click("#tileNom");
  assert.match(await texto(p, "#nomMetaRes"), new RegExp("te faltan " + m[1].replace(/\./g, "\\.") + " €"));
  await p.fill("#nomMeta", "1000");
  assert.match(await texto(p, "#nomMetaRes"), /¡Meta de 1\.000 € cumplida!/);
  await cerrar(p);
  // Facturando eso con el mismo score por euro, la nómina llega; con 20 € menos, no
  const con = async f => {
    const q = await abrir(mes(40000 + f, 300 + f * 300 / 40000), "2026-11-20T12:00:00");
    const r = { neto: euros((await nomina(q)).match(/([\d.]+,\d\d) €/)[1]), h: await texto(q, "#hNom") };
    await cerrar(q);
    return r;
  };
  const llega = await con(falta);
  assert.ok(llega.neto >= 1300, "con " + falta + " € más: " + llega.neto);
  assert.match(llega.h, /¡Meta de 1\.300 € cumplida!/);
  const corta = await con(falta - 20);
  assert.ok(corta.neto < 1300, "con " + (falta - 20) + " € más: " + corta.neto);
});

test("la meta en un mes cerrado, con el fijo de sobra, sin ventas aún y con el incentivo al mes siguiente", async () => {
  // Octubre, cerrado, con 300 € cobrados: 1.100 + 300 → 1.169 netos
  const oct = meta => ({ ventas: [], overrides: { "2026-10": { cobrado: 300 } }, nomina: { "2026-10": NOM({ fijo: 1100, irpf: 10, meta }) } });
  let p = await abrir(oct(1200), "2026-11-20T12:00:00");
  await p.click("#prevM");
  assert.match(await texto(p, "#hNom"), /Meta de 1\.200 €: te quedaste a 31,00 €/);
  await cerrar(p);
  p = await abrir(oct(1150), "2026-11-20T12:00:00");
  await p.click("#prevM");
  assert.match(await texto(p, "#hNom"), /Meta de 1\.150 €: cumplida ✓/);
  // Noviembre, en curso y sin ventas: el fijo solo da 918,50
  await p.click("#nextM");
  assert.match(await texto(p, "#hNom"), /apunta tus primeras ventas y te digo cuánto te falta/);
  await cerrar(p);
  p = await abrir(oct(900), "2026-11-20T12:00:00");
  assert.match(await texto(p, "#hNom"), /Con el fijo ya llegas a tus 900 €/);
  await cerrar(p);
  // Si el incentivo se cobra al mes siguiente, la meta es para la nómina de
  // diciembre, que lleva paga extra: la meta no la cuenta
  const e = mesAMano("2026-11", 40000, 300, 45, 38, 100,
    { nomina: { "2026-11": NOM({ fijo: 1100, irpf: 10, meta: 1300, desfase: 1, meses: [7, 12] }) } });
  p = await abrir(e, "2026-11-20T12:00:00");
  assert.match(await texto(p, "#hNom"), /Para cobrar 1\.300 € en la nómina de diciembre: te faltan [\d.]+ € de facturación.*\(sin la paga extra\)/);
  await cerrar(p);
});

test("metas al azar: facturando lo que dice la app se llega, y con un 1 % menos no", async () => {
  let seed = 31;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const p = await abrir(undefined, "2026-11-20T12:00:00");
  const cargar = async e => { await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(e)]); await p.reload(); };
  let comprobadas = 0;
  for (let k = 0; k < 20 && comprobadas < 10; k++) {
    const fact = ri(15000, 90000), ratio = ri(4, 12) / 1000, care = ri(20, 60), seg = ri(20, 50);
    const cfg = NOM({ fijo: ri(700, 2000), irpf: ri(200, 2000) / 100, meta: ri(900, 2600) });
    const mes = f => mesAMano("2026-11", fact + f, Math.round((fact * ratio + f * ratio) * 100) / 100, care, seg, 100, { nomina: { "2026-11": cfg } });
    await cargar(mes(0));
    const m = (await texto(p, "#hNom")).match(/te faltan ([\d.]+) € de facturación/);
    if (!m) continue;
    const falta = parseInt(m[1].replace(/\./g, ""), 10);
    const neto = async f => { await cargar(mes(f)); return euros((await nomina(p)).match(/([\d.]+,\d\d) €/)[1]); };
    const llega = await neto(falta);
    assert.ok(llega >= cfg.meta, JSON.stringify({ fact, ratio, care, seg, cfg, falta, llega }));
    // Y no pide de más: con un 1 % menos (20 € como poco) no llega. El margen de
    // 3 céntimos de neto son unos euros de facturación, más con los × 0,25
    const tol = Math.max(20, Math.ceil(falta * 0.01));
    if (falta > tol) {
      const corta = await neto(falta - tol);
      assert.ok(corta < cfg.meta, JSON.stringify({ fact, ratio, care, seg, cfg, falta, tol, corta }));
    }
    comprobadas++;
  }
  assert.ok(comprobadas >= 8, "comprobadas " + comprobadas);
  await cerrar(p);
});
