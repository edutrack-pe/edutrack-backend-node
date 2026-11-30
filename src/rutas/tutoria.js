"use strict";
/** Actas de tutoría (RF-08), calendario, tareas y avisos preventivos al apoderado (RF-11). */
const express = require("express");
const { enLista } = require("../db/conexion");
const { HttpError } = require("../errores");
const {
  ActaIn, ActaEstadoIn, EventoIn, TareaEntregaIn, ConsultaEstudianteId, bandera, z,
} = require("../esquemas");
const { diasEntre, formatoCorto, hoy, sumarDias } = require("../fechas");
const { autenticar, requiereRol } = require("../seguridad");
const { entero, validar, paramEntero } = require("../validacion");
const { aulasVisibles, obtenerEstudiante, verificarAula } = require("../servicios/acceso");
const { actaOut, bool } = require("../servicios/salidas");
const { h, dbDe } = require("./comun");

const router = express.Router();
const DIAS_AVISO = 8;

router.get("/actas", requiereRol("tutor", "director"), h(async (req, res) => {
  const db = dbDe(req);
  const { estudiante_id: id } = validar(ConsultaEstudianteId, req.query, "query");
  await obtenerEstudiante(db, req.user, id);
  const actas = await db.all("SELECT * FROM actatutoria WHERE estudiante_id = ? ORDER BY fecha DESC, id DESC", [id]);
  res.json(actas.map(actaOut));
}));

router.post("/actas", requiereRol("tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(ActaIn, req.body);
  await obtenerEstudiante(db, req.user, data.estudiante_id);
  const { insertId } = await db.run(
    "INSERT INTO actatutoria (estudiante_id, tutor_id, fecha, acuerdos, compromisos, estado) VALUES (?, ?, ?, ?, ?, ?)",
    [data.estudiante_id, req.user.id, data.fecha, data.acuerdos, data.compromisos, data.estado]);
  res.status(201).json(actaOut(await db.get("SELECT * FROM actatutoria WHERE id = ?", [insertId])));
}));

router.patch("/actas/:acta_id/estado", requiereRol("tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const id = paramEntero(req, "acta_id");
  const data = validar(ActaEstadoIn, req.body);
  const acta = await db.get("SELECT * FROM actatutoria WHERE id = ?", [id]);
  if (!acta) throw new HttpError(404, "Acta no encontrada");
  await obtenerEstudiante(db, req.user, acta.estudiante_id);
  await db.run("UPDATE actatutoria SET estado = ? WHERE id = ?", [data.estado, id]);
  res.json(actaOut({ ...acta, estado: data.estado }));
}));

const eventoOut = (e, dia) => ({
  id: e.id, aula_id: e.aula_id, curso_id: e.curso_id ?? null, titulo: e.titulo, fecha: e.fecha,
  dias_restantes: diasEntre(dia, e.fecha),
});

const ConsultaCalendario = z.object({
  aula_id: z.preprocess((v) => (v === "" ? undefined : v), entero().optional()),
  proximos: bandera(),
});

router.get("/calendario", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const q = validar(ConsultaCalendario, req.query, "query");
  const where = [];
  const params = [];
  const visibles = await aulasVisibles(db, req.user);
  if (q.aula_id !== undefined) {
    where.push("aula_id = ?");
    params.push(q.aula_id);
  }
  if (visibles !== null) {
    where.push(`aula_id IN ${enLista(visibles)}`);
    params.push(...visibles);
  }
  const dia = hoy();
  if (q.proximos) {
    where.push("fecha >= ? AND fecha <= ?");
    params.push(dia, sumarDias(dia, DIAS_AVISO));
  }
  const eventos = await db.all(
    `SELECT * FROM eventocalendario ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY fecha`, params);
  res.json(eventos.map((e) => eventoOut(e, dia)));
}));

router.post("/calendario", requiereRol("docente", "tutor", "director"), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(EventoIn, req.body);
  await verificarAula(db, req.user, data.aula_id);
  const { insertId } = await db.run("INSERT INTO eventocalendario (aula_id, curso_id, titulo, fecha) VALUES (?, ?, ?, ?)",
    [data.aula_id, data.curso_id, data.titulo, data.fecha]);
  res.status(201).json(eventoOut(await db.get("SELECT * FROM eventocalendario WHERE id = ?", [insertId]), hoy()));
}));

// ---------- RF-11 · Tareas y avisos preventivos ----------

const tareaOut = (t, dia) => ({
  id: t.id, estudiante_id: t.estudiante_id, curso_id: t.curso_id, curso: t.curso ?? null, titulo: t.titulo,
  fecha_entrega: t.fecha_entrega, entregada: bool(t.entregada), dias_restantes: diasEntre(dia, t.fecha_entrega),
});

const ConsultaTareas = z.object({ estudiante_id: entero(), solo_pendientes: bandera() });

router.get("/tareas", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const q = validar(ConsultaTareas, req.query, "query");
  await obtenerEstudiante(db, req.user, q.estudiante_id); // el apoderado solo ve a sus hijos
  const tareas = await db.all(
    `SELECT t.*, c.nombre AS curso FROM tarea t JOIN curso c ON c.id = t.curso_id
     WHERE t.estudiante_id = ? ${q.solo_pendientes ? "AND t.entregada = 0" : ""} ORDER BY t.fecha_entrega, t.id`,
    [q.estudiante_id]);
  const dia = hoy();
  res.json(tareas.map((t) => tareaOut(t, dia)));
}));

router.patch("/tareas/:tarea_id/entrega", requiereRol("docente"), h(async (req, res) => {
  const db = dbDe(req);
  const id = paramEntero(req, "tarea_id");
  const data = validar(TareaEntregaIn, req.body);
  const tarea = await db.get("SELECT * FROM tarea WHERE id = ?", [id]);
  if (!tarea) throw new HttpError(404, "Tarea no encontrada");
  const curso = await db.get("SELECT * FROM curso WHERE id = ?", [tarea.curso_id]);
  if (!curso || curso.docente_id !== req.user.id) throw new HttpError(403, "Solo puedes actualizar tareas de tus cursos");
  await db.run("UPDATE tarea SET entregada = ? WHERE id = ?", [data.entregada, id]);
  res.json(tareaOut({ ...tarea, entregada: data.entregada, curso: curso.nombre }, hoy()));
}));

const cuando = (dias) => (dias === 0 ? "hoy" : dias === 1 ? "mañana" : `en ${dias} días`);

router.get("/avisos", requiereRol("padre"), h(async (req, res) => {
  const db = dbDe(req);
  const dia = hoy();
  const limite = sumarDias(dia, DIAS_AVISO);
  const salida = [];
  for (const est of await db.all("SELECT * FROM estudiante WHERE apoderado_id = ? ORDER BY id", [req.user.id])) {
    const nombre = est.nombres ? est.nombres.split(/\s+/)[0] : est.nombres;
    const completo = `${est.nombres} ${est.apellidos}`;
    const eventos = await db.all("SELECT * FROM eventocalendario WHERE aula_id = ? AND fecha >= ? AND fecha <= ?",
      [est.aula_id, dia, limite]);
    for (const e of eventos) {
      const dias = diasEntre(dia, e.fecha);
      salida.push({
        tipo: "evaluacion", estudiante_id: est.id, estudiante: completo, titulo: e.titulo, fecha: e.fecha,
        dias_restantes: dias,
        mensaje: `Aviso preventivo: «${e.titulo}» de ${nombre} es ${cuando(dias)} (${formatoCorto(e.fecha)}).`,
      });
    }
    const tareas = await db.all(
      "SELECT * FROM tarea WHERE estudiante_id = ? AND entregada = 0 AND fecha_entrega >= ? AND fecha_entrega <= ?",
      [est.id, dia, limite]);
    for (const t of tareas) {
      const dias = diasEntre(dia, t.fecha_entrega);
      salida.push({
        tipo: "tarea", estudiante_id: est.id, estudiante: completo, titulo: t.titulo, fecha: t.fecha_entrega,
        dias_restantes: dias,
        mensaje: `Tarea pendiente: «${t.titulo}» de ${nombre} vence ${cuando(dias)} (${formatoCorto(t.fecha_entrega)}).`,
      });
    }
  }
  salida.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.tipo.localeCompare(b.tipo) || a.estudiante_id - b.estudiante_id);
  res.json(salida);
}));

module.exports = router;
