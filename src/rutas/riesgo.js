"use strict";
/** Predicción (RF-04), panorama (RF-05), alertas (RF-06), reporte PDF (RF-09), modelo y umbrales (RF-10). */
const express = require("express");
const { enLista } = require("../db/conexion");
const { HttpError } = require("../errores");
const { ConfigRiesgoIO, ConsultaBimestre, ConsultaDashboard, bandera, z } = require("../esquemas");
const { hoy, aIso } = require("../fechas");
const { autenticar, requiereRol } = require("../seguridad");
const { validar, paramEntero } = require("../validacion");
const { aulasVisibles, auditar, obtenerEstudiante, verificarAula } = require("../servicios/acceso");
const { aModeloOut } = require("../servicios/ml");
const {
  obtenerConfig, predecirAula, predecirEstudiante, ultimaPrediccion, ultimasPredicciones,
} = require("../servicios/prediccion");
const { reporteAulaPdf } = require("../servicios/reportes");
const { bool, prediccionOut, redondear } = require("../servicios/salidas");
const { h, dbDe, mlDe } = require("./comun");

const router = express.Router();

const MSG_PDF_SIN_DATOS = "No hay datos para generar el documento PDF";
const RANGOS_NOTAS = [["0–10", 0, 10.5], ["11–13", 10.5, 13.5], ["14–16", 13.5, 16.5], ["17–20", 16.5, 20.01]];

router.post("/predicciones/aula/:aula_id", requiereRol("analista", "director", "tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const aulaId = paramEntero(req, "aula_id");
  const { bimestre } = validar(ConsultaBimestre, req.query, "query");
  const aula = await verificarAula(db, req.user, aulaId);
  res.json(await predecirAula(db, mlDe(req), aula, bimestre));
}));

router.post("/predicciones/estudiante/:estudiante_id", requiereRol("analista", "director", "tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const id = paramEntero(req, "estudiante_id");
  const { bimestre } = validar(ConsultaBimestre, req.query, "query");
  const est = await obtenerEstudiante(db, req.user, id);
  res.json(prediccionOut(await predecirEstudiante(db, mlDe(req), est, bimestre)));
}));

router.get("/predicciones/estudiante/:estudiante_id", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const id = paramEntero(req, "estudiante_id");
  await obtenerEstudiante(db, req.user, id);
  const filas = await db.all("SELECT * FROM prediccion WHERE estudiante_id = ? ORDER BY fecha DESC, id DESC", [id]);
  res.json(filas.map(prediccionOut));
}));

/** RF-05 · Tasa de asistencia del conjunto filtrado (sesiones presentes / registradas). */
async function asistenciaPct(db, ids) {
  if (!ids.length) return null;
  const { total, presentes } = await db.get(
    `SELECT COUNT(*) AS total, COALESCE(SUM(presente), 0) AS presentes FROM asistencia WHERE estudiante_id IN ${enLista(ids)}`,
    ids);
  return Number(total) ? redondear((100 * Number(presentes)) / Number(total), 1) : null;
}

/** RF-05 · Histograma: cuántos estudiantes tienen su promedio en cada rango de la escala vigesimal. */
async function distribucionNotas(db, ids) {
  const promedios = ids.length ? (await db.all(
    `SELECT AVG(valor) AS p FROM nota WHERE estudiante_id IN ${enLista(ids)} GROUP BY estudiante_id`, ids))
    .map((f) => f.p).filter((p) => p !== null) : [];
  return RANGOS_NOTAS.map(([rango, lo, hi]) => ({
    rango, estudiantes: promedios.filter((p) => Number(p) >= lo && Number(p) < hi).length,
  }));
}

router.get("/dashboard/resumen", requiereRol("director", "tutor", "analista", "docente"), h(async (req, res) => {
  const db = dbDe(req);
  const q = validar(ConsultaDashboard, req.query, "query");
  const where = [];
  const params = [];
  const visibles = await aulasVisibles(db, req.user);
  if (visibles !== null) {
    where.push(`id IN ${enLista(visibles)}`);
    params.push(...visibles);
  }
  if (q.grado !== undefined) {
    where.push("grado = ?");
    params.push(q.grado);
  }
  if (q.seccion) {
    where.push("seccion = ?");
    params.push(q.seccion.trim().toUpperCase());
  }
  const aulas = await db.all(
    `SELECT * FROM aula ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY grado, seccion`, params);
  const aulaIds = aulas.map((a) => a.id);
  const estudiantes = aulaIds.length
    ? await db.all(`SELECT id, aula_id FROM estudiante WHERE aula_id IN ${enLista(aulaIds)}`, aulaIds) : [];
  const preds = await ultimasPredicciones(db, estudiantes.map((e) => e.id));
  const conteos = new Map(aulas.map((a) => [a.id, { verde: 0, amarillo: 0, rojo: 0, sin_calcular: 0, total: 0 }]));
  for (const e of estudiantes) {
    const c = conteos.get(e.aula_id);
    const pred = preds.get(e.id);
    c[pred ? pred.riesgo : "sin_calcular"] += 1;
    c.total += 1;
  }
  const resumenAulas = aulas.map((a) => ({
    aula_id: a.id, aula: a.nombre, grado: a.grado, seccion: a.seccion, ...conteos.get(a.id),
  }));
  const suma = (campo) => resumenAulas.reduce((acc, a) => acc + a[campo], 0);
  const total = suma("total");
  const sinCalcular = suma("sin_calcular");
  const evaluados = total - sinCalcular;
  const niveles = { verde: suma("verde"), amarillo: suma("amarillo"), rojo: suma("rojo") };
  const porcentajes = Object.fromEntries(Object.entries(niveles)
    .map(([n, v]) => [n, evaluados ? redondear((100 * v) / evaluados, 1) : 0.0]));
  const ids = estudiantes.map((e) => e.id);
  res.json({
    total_estudiantes: total, evaluados, ...niveles, sin_calcular: sinCalcular, porcentajes, aulas: resumenAulas,
    asistencia_pct: await asistenciaPct(db, ids), distribucion_notas: await distribucionNotas(db, ids),
  });
}));

async function alertaOut(db, a) {
  const est = await db.get("SELECT * FROM estudiante WHERE id = ?", [a.estudiante_id]);
  const aula = est ? await db.get("SELECT nombre FROM aula WHERE id = ?", [est.aula_id]) : null;
  const pred = a.prediccion_id ? await db.get("SELECT factores FROM prediccion WHERE id = ?", [a.prediccion_id]) : null;
  return {
    id: a.id, estudiante_id: a.estudiante_id, prediccion_id: a.prediccion_id ?? null, riesgo: a.riesgo,
    probabilidad: a.probabilidad ?? null, mensaje: a.mensaje, leida: bool(a.leida), fecha: aIso(a.fecha),
    estudiante: est ? `${est.apellidos}, ${est.nombres}` : null,
    aula: aula ? aula.nombre : null,
    factores: pred ? JSON.parse(pred.factores) : [],
  };
}

async function alertaVisible(db, user, id) {
  const alerta = await db.get("SELECT * FROM alerta WHERE id = ?", [id]);
  if (!alerta || (user.rol === "tutor" && alerta.tutor_id !== user.id)) throw new HttpError(404, "Alerta no encontrada");
  return alerta;
}

router.get("/alertas", requiereRol("tutor", "director"), h(async (req, res) => {
  const db = dbDe(req);
  const { solo_no_leidas: soloNoLeidas } = validar(z.object({ solo_no_leidas: bandera() }), req.query, "query");
  const where = [];
  const params = [];
  if (req.user.rol === "tutor") {
    where.push("tutor_id = ?");
    params.push(req.user.id);
  }
  if (soloNoLeidas) where.push("leida = 0");
  const filas = await db.all(
    `SELECT * FROM alerta ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY fecha DESC, id DESC`, params);
  const salida = [];
  for (const a of filas) salida.push(await alertaOut(db, a));
  res.json(salida);
}));

router.get("/alertas/:alerta_id", requiereRol("tutor", "director"), h(async (req, res) => {
  const db = dbDe(req);
  res.json(await alertaOut(db, await alertaVisible(db, req.user, paramEntero(req, "alerta_id"))));
}));

router.patch("/alertas/:alerta_id/leer", requiereRol("tutor", "director"), h(async (req, res) => {
  const db = dbDe(req);
  const alerta = await alertaVisible(db, req.user, paramEntero(req, "alerta_id"));
  await db.run("UPDATE alerta SET leida = 1 WHERE id = ?", [alerta.id]);
  res.json(await alertaOut(db, { ...alerta, leida: 1 }));
}));

router.get("/reportes/aula/:aula_id/pdf", requiereRol("director", "tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const aula = await verificarAula(db, req.user, paramEntero(req, "aula_id"));
  const colegio = await db.get("SELECT nombre FROM colegio WHERE id = ?", [aula.colegio_id]);
  const filas = [];
  for (const est of await db.all("SELECT * FROM estudiante WHERE aula_id = ? ORDER BY apellidos", [aula.id])) {
    const { promedio } = await db.get("SELECT AVG(valor) AS promedio FROM nota WHERE estudiante_id = ?", [est.id]);
    const { faltas } = await db.get(
      "SELECT COUNT(*) AS faltas FROM asistencia WHERE estudiante_id = ? AND presente = 0", [est.id]);
    const pred = await ultimaPrediccion(db, est.id);
    filas.push({
      codigo: est.codigo, nombre: `${est.apellidos}, ${est.nombres}`,
      promedio: promedio !== null ? Number(promedio) : null, inasistencias: Number(faltas),
      riesgo: pred ? pred.riesgo : null, probabilidad: pred ? pred.probabilidad : null,
    });
  }
  if (!filas.some((f) => f.promedio !== null || f.riesgo)) throw new HttpError(404, MSG_PDF_SIN_DATOS);
  await auditar(db, req.user, "exportar_pdf", `aula:${aula.id}`);
  const pdf = await reporteAulaPdf(colegio ? colegio.nombre : "", aula.nombre, filas);
  const archivo = aula.nombre.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase() || String(aula.id);
  const nombre = `reporte_bimestral_${hoy().slice(0, 4)}_${archivo}.pdf`;
  // inline: el navegador muestra la vista previa; el nombre se conserva al descargar.
  res.set("Content-Disposition", `inline; filename="${nombre}"`).type("application/pdf").send(pdf);
}));

router.get("/modelo", requiereRol("director", "analista"), h(async (req, res) => {
  res.json(aModeloOut(await mlDe(req).infoModelo()));
}));

router.get("/config/riesgo", requiereRol("analista", "director"), h(async (req, res) => {
  const c = await obtenerConfig(dbDe(req));
  res.json({ umbral_amarillo: c.umbral_amarillo, umbral_rojo: c.umbral_rojo });
}));

router.put("/config/riesgo", requiereRol("analista"), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(ConfigRiesgoIO, req.body);
  await obtenerConfig(db);
  await db.run("UPDATE configriesgo SET umbral_amarillo = ?, umbral_rojo = ? WHERE id = 1",
    [data.umbral_amarillo, data.umbral_rojo]);
  res.json(data);
}));

module.exports = router;
