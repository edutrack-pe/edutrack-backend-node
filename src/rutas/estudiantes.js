"use strict";
/** Aulas, cursos, apoderados, estudiantes (HU02: registro, consulta y edición) y ficha académica (RF-02). */
const express = require("express");
const { enLista } = require("../db/conexion");
const { HttpError } = require("../errores");
const { EstudianteIn, EstudianteUpdate, ConsultaEstudiantes, ConsultaAula } = require("../esquemas");
const { hoy } = require("../fechas");
const { autenticar, requiereRol } = require("../seguridad");
const { validar, paramEntero } = require("../validacion");
const {
  aulasVisibles, auditar, obtenerEstudiante, obtenerEstudianteEditable, verificarAula,
} = require("../servicios/acceso");
const { ultimaPrediccion, ultimasPredicciones } = require("../servicios/prediccion");
const {
  aulaOut, bool, conductaOut, cursoOut, estudianteOut, notaOut, prediccionOut, redondear,
} = require("../servicios/salidas");
const { h, dbDe } = require("./comun");

const router = express.Router();

router.get("/aulas", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const visibles = await aulasVisibles(db, req.user);
  const filtro = visibles === null ? "" : `WHERE id IN ${enLista(visibles)}`;
  const aulas = await db.all(`SELECT * FROM aula ${filtro} ORDER BY grado, seccion`, visibles || []);
  res.json(aulas.map(aulaOut));
}));

router.get("/cursos", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const { aula_id: aulaId } = validar(ConsultaAula, req.query, "query");
  const condiciones = [];
  const params = [];
  if (req.user.rol === "docente") {
    condiciones.push("docente_id = ?");
    params.push(req.user.id);
  } else {
    const visibles = await aulasVisibles(db, req.user);
    if (visibles !== null) {
      condiciones.push(`aula_id IN ${enLista(visibles)}`);
      params.push(...visibles);
    }
  }
  if (aulaId !== undefined) {
    condiciones.push("aula_id = ?");
    params.push(aulaId);
  }
  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
  res.json((await db.all(`SELECT * FROM curso ${where} ORDER BY aula_id, nombre`, params)).map(cursoOut));
}));

router.get("/apoderados", requiereRol("director", "analista"), h(async (req, res) => {
  const filas = await dbDe(req).all("SELECT id, nombre, email FROM `user` WHERE rol = 'padre' AND activo = 1 ORDER BY nombre");
  res.json(filas);
}));

/** Consulta base de estudiantes visibles para el usuario. */
async function filtroEstudiantes(db, user) {
  if (user.rol === "padre") return { where: ["e.apoderado_id = ?"], params: [user.id] };
  const aulas = await aulasVisibles(db, user);
  if (aulas === null) return { where: [], params: [] };
  return { where: [`e.aula_id IN ${enLista(aulas)}`], params: [...aulas] };
}

router.get("/estudiantes", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const q = validar(ConsultaEstudiantes, req.query, "query");
  const { where, params } = await filtroEstudiantes(db, req.user);
  let join = "";
  if (q.aula_id !== undefined) {
    where.push("e.aula_id = ?");
    params.push(q.aula_id);
  }
  if (q.grado !== undefined || q.seccion) {
    join = "JOIN aula a ON a.id = e.aula_id";
    if (q.grado !== undefined) {
      where.push("a.grado = ?");
      params.push(q.grado);
    }
    if (q.seccion) {
      where.push("a.seccion = ?");
      params.push(q.seccion.trim().toUpperCase());
    }
  }
  const sql = `SELECT e.* FROM estudiante e ${join} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY e.apellidos, e.nombres`;
  const estudiantes = await db.all(sql, params);
  const preds = await ultimasPredicciones(db, estudiantes.map((e) => e.id));
  const salida = [];
  for (const est of estudiantes) {
    const pred = preds.get(est.id);
    if (q.riesgo !== undefined && (!pred || pred.riesgo !== q.riesgo)) continue;
    if (q.sin_calcular && pred) continue;
    salida.push(estudianteOut(est, pred));
  }
  res.json(salida);
}));

async function validarRelaciones(db, data) {
  if (!(await db.get("SELECT id FROM aula WHERE id = ?", [data.aula_id]))) throw new HttpError(404, "Aula no encontrada");
  if (data.apoderado_id !== null) {
    const apoderado = await db.get("SELECT rol FROM `user` WHERE id = ?", [data.apoderado_id]);
    if (!apoderado || apoderado.rol !== "padre") throw new HttpError(422, "El apoderado indicado no existe");
  }
}

router.post("/estudiantes", requiereRol("director", "analista"), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(EstudianteIn, req.body);
  if (await db.get("SELECT id FROM estudiante WHERE codigo = ?", [data.codigo])) {
    throw new HttpError(409, "Ya existe un estudiante con ese código");
  }
  await validarRelaciones(db, data);
  const { insertId } = await db.run(
    "INSERT INTO estudiante (codigo, nombres, apellidos, aula_id, apoderado_id) VALUES (?, ?, ?, ?, ?)",
    [data.codigo, data.nombres, data.apellidos, data.aula_id, data.apoderado_id]);
  const est = await db.get("SELECT * FROM estudiante WHERE id = ?", [insertId]);
  await auditar(db, req.user, "crear_estudiante", `estudiante:${insertId}`);
  res.status(201).json(estudianteOut(est));
}));

router.put("/estudiantes/:estudiante_id", requiereRol("director", "analista", "tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const id = paramEntero(req, "estudiante_id");
  const data = validar(EstudianteUpdate, req.body);
  const est = await obtenerEstudianteEditable(db, req.user, id);
  if (req.user.rol === "tutor" && (data.aula_id !== est.aula_id || data.apoderado_id !== (est.apoderado_id ?? null))) {
    throw new HttpError(403, "El tutor solo puede corregir nombres y apellidos");
  }
  await validarRelaciones(db, data);
  if (req.user.rol !== "tutor") await verificarAula(db, req.user, data.aula_id);
  await db.run("UPDATE estudiante SET nombres = ?, apellidos = ?, aula_id = ?, apoderado_id = ? WHERE id = ?",
    [data.nombres, data.apellidos, data.aula_id, data.apoderado_id, id]);
  const actualizado = await db.get("SELECT * FROM estudiante WHERE id = ?", [id]);
  const pred = await ultimaPrediccion(db, id);
  await auditar(db, req.user, "editar_estudiante", `estudiante:${id}`);
  res.json(estudianteOut(actualizado, pred));
}));

router.get("/estudiantes/:estudiante_id", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const est = await obtenerEstudiante(db, req.user, paramEntero(req, "estudiante_id"));
  await auditar(db, req.user, "ver_ficha", `estudiante:${est.id}`);

  const notas = await db.all(
    `SELECT n.*, c.nombre AS curso FROM nota n JOIN curso c ON c.id = n.curso_id
     WHERE n.estudiante_id = ? ORDER BY n.bimestre, c.nombre`, [est.id]);
  const { total, faltas } = await db.get(
    "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN presente = 0 THEN 1 ELSE 0 END), 0) AS faltas FROM asistencia WHERE estudiante_id = ?",
    [est.id]);
  const conducta = await db.all("SELECT * FROM conducta WHERE estudiante_id = ? ORDER BY bimestre", [est.id]);
  const tareas = (await db.all("SELECT entregada FROM tarea WHERE estudiante_id = ? AND fecha_entrega <= ?", [est.id, hoy()]))
    .map((t) => bool(t.entregada));
  const pred = await ultimaPrediccion(db, est.id);
  const pautas = pred ? await db.all("SELECT factor, texto FROM pauta WHERE prediccion_id = ? ORDER BY id", [pred.id]) : [];
  const aula = await db.get("SELECT nombre FROM aula WHERE id = ?", [est.aula_id]);
  const totalN = Number(total);
  const faltasN = Number(faltas);

  res.json({
    estudiante: estudianteOut(est, pred),
    aula: aula.nombre,
    notas: notas.map(notaOut),
    asistencias_total: totalN,
    inasistencias: faltasN,
    asistencia_pct: totalN ? redondear((100 * (totalN - faltasN)) / totalN, 1) : null,
    conducta: conducta.map(conductaOut),
    tareas_entregadas_pct: tareas.length ? redondear(tareas.filter(Boolean).length / tareas.length, 3) : null,
    prediccion: pred ? prediccionOut(pred) : null,
    pautas: pautas.map((p) => ({ factor: p.factor, texto: p.texto })),
  });
}));

module.exports = router;
