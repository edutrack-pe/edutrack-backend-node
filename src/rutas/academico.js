"use strict";
/** Notas, conducta, asistencias, carga masiva (RF-03) y encuestas sociofamiliares. */
const express = require("express");
const multer = require("multer");
const { HttpError, errorValidacion } = require("../errores");
const {
  NotaIn, NotaUpdate, ConductaIn, AsistenciaIn, EncuestaIn, ConsultaEstudianteId, ConsultaTipo,
} = require("../esquemas");
const { ahoraDb } = require("../fechas");
const { autenticar, requiereRol } = require("../seguridad");
const { validar, paramEntero } = require("../validacion");
const { obtenerEstudiante, obtenerEstudianteEditable } = require("../servicios/acceso");
const { MAX_BYTES, PLANTILLAS, leerArchivo, importar } = require("../servicios/ingesta");
const { asistenciaOut, conductaOut, notaOut } = require("../servicios/salidas");
const { h, dbDe } = require("./comun");

const router = express.Router();

// Solo el docente registra notas (de sus cursos); director, analista, tutor y apoderado las consultan.
const PUEDEN_REGISTRAR_NOTAS = ["docente"];
const PUEDEN_REGISTRAR_ASISTENCIA = ["docente", "director", "analista", "tutor"];

const notaConCurso = (db, id) => db.get(
  "SELECT n.*, c.nombre AS curso FROM nota n JOIN curso c ON c.id = n.curso_id WHERE n.id = ?", [id]);

router.get("/notas", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const { estudiante_id: id } = validar(ConsultaEstudianteId, req.query, "query");
  await obtenerEstudiante(db, req.user, id);
  const filas = await db.all(
    `SELECT n.*, c.nombre AS curso FROM nota n JOIN curso c ON c.id = n.curso_id
     WHERE n.estudiante_id = ? ORDER BY n.bimestre, c.nombre`, [id]);
  res.json(filas.map(notaOut));
}));

router.post("/notas", requiereRol(...PUEDEN_REGISTRAR_NOTAS), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(NotaIn, req.body);
  const est = await obtenerEstudiante(db, req.user, data.estudiante_id);
  const curso = await db.get("SELECT * FROM curso WHERE id = ?", [data.curso_id]);
  if (!curso || curso.aula_id !== est.aula_id) throw new HttpError(400, "El curso no pertenece al aula del estudiante");
  if (curso.docente_id !== req.user.id) throw new HttpError(403, "Solo puedes registrar notas de tus cursos");
  if (await db.get("SELECT id FROM nota WHERE estudiante_id = ? AND curso_id = ? AND bimestre = ?",
    [est.id, curso.id, data.bimestre])) {
    throw new HttpError(409, "Ya existe la nota de este curso y bimestre; edítela en lugar de registrarla otra vez");
  }
  const { insertId } = await db.run("INSERT INTO nota (estudiante_id, curso_id, bimestre, valor) VALUES (?, ?, ?, ?)",
    [data.estudiante_id, data.curso_id, data.bimestre, data.valor]);
  res.status(201).json(notaOut(await notaConCurso(db, insertId)));
}));

router.put("/notas/:nota_id", requiereRol(...PUEDEN_REGISTRAR_NOTAS), h(async (req, res) => {
  const db = dbDe(req);
  const id = paramEntero(req, "nota_id");
  const data = validar(NotaUpdate, req.body);
  const nota = await db.get("SELECT * FROM nota WHERE id = ?", [id]);
  if (!nota) throw new HttpError(404, "Nota no encontrada");
  const curso = await db.get("SELECT * FROM curso WHERE id = ?", [nota.curso_id]);
  if (curso.docente_id !== req.user.id) throw new HttpError(403, "Solo puedes corregir notas de tus cursos");
  await db.run("UPDATE nota SET valor = ? WHERE id = ?", [data.valor, id]);
  res.json(notaOut(await notaConCurso(db, id)));
}));

router.put("/conducta", requiereRol("tutor", "docente"), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(ConductaIn, req.body);
  await obtenerEstudianteEditable(db, req.user, data.estudiante_id); // tutor: sus aulas · docente: aulas donde dicta
  const registro = await db.get("SELECT id FROM conducta WHERE estudiante_id = ? AND bimestre = ?",
    [data.estudiante_id, data.bimestre]);
  let id;
  if (registro) {
    id = registro.id;
    await db.run("UPDATE conducta SET valor = ?, observacion = ? WHERE id = ?", [data.valor, data.observacion, id]);
  } else {
    id = (await db.run("INSERT INTO conducta (estudiante_id, bimestre, valor, observacion) VALUES (?, ?, ?, ?)",
      [data.estudiante_id, data.bimestre, data.valor, data.observacion])).insertId;
  }
  res.json(conductaOut(await db.get("SELECT * FROM conducta WHERE id = ?", [id])));
}));

router.get("/asistencias", autenticar, h(async (req, res) => {
  const db = dbDe(req);
  const { estudiante_id: id } = validar(ConsultaEstudianteId, req.query, "query");
  await obtenerEstudiante(db, req.user, id);
  res.json((await db.all("SELECT * FROM asistencia WHERE estudiante_id = ? ORDER BY fecha", [id])).map(asistenciaOut));
}));

router.post("/asistencias", requiereRol(...PUEDEN_REGISTRAR_ASISTENCIA), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(AsistenciaIn, req.body);
  await obtenerEstudiante(db, req.user, data.estudiante_id);
  if (await db.get("SELECT id FROM asistencia WHERE estudiante_id = ? AND fecha = ?", [data.estudiante_id, data.fecha])) {
    throw new HttpError(409, "Ya existe la asistencia de ese día para el estudiante");
  }
  const { insertId } = await db.run("INSERT INTO asistencia (estudiante_id, fecha, presente) VALUES (?, ?, ?)",
    [data.estudiante_id, data.fecha, data.presente]);
  res.status(201).json(asistenciaOut(await db.get("SELECT * FROM asistencia WHERE id = ?", [insertId])));
}));

router.get("/ingesta/plantilla", h(async (req, res) => {
  const { tipo } = validar(ConsultaTipo, req.query, "query");
  const ejemplo = { notas: "A0001,Matemática,1,14", asistencias: "A0001,2026-03-10,1" }[tipo];
  res.type("text/plain; charset=utf-8").send(`${PLANTILLAS[tipo].join(",")}\n${ejemplo}\n`);
}));

const subida = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } }).single("archivo");

function recibirArchivo(req, res, next) {
  subida(req, res, (e) => {
    if (!e) return next();
    if (e.code === "LIMIT_FILE_SIZE") return next(new HttpError(413, "El archivo supera el tamaño máximo de 5 MB"));
    return next(new HttpError(400, `No se pudo leer el archivo: ${e.message}`));
  });
}

router.post("/ingesta/csv", requiereRol(...PUEDEN_REGISTRAR_NOTAS), recibirArchivo, h(async (req, res) => {
  const { tipo } = validar(ConsultaTipo, req.query, "query");
  if (!req.file) {
    throw errorValidacion([{ loc: ["body", "archivo"], msg: "Este campo es obligatorio", type: "missing" }]);
  }
  const tabla = await leerArchivo(req.file.originalname, req.file.buffer);
  res.json(await importar(dbDe(req), tipo, tabla, req.user.id));
}));

router.post("/encuestas", requiereRol("padre", "analista", "tutor"), h(async (req, res) => {
  const db = dbDe(req);
  const data = validar(EncuestaIn, req.body);
  await obtenerEstudiante(db, req.user, data.estudiante_id);
  const { insertId } = await db.run(
    `INSERT INTO encuestasociofamiliar (estudiante_id, horas_estudio, nivel_edu_padres, acceso_tecnologia,
     tiempo_disponible_padres, comunicacion_familiar, fecha) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [data.estudiante_id, data.horas_estudio, data.nivel_edu_padres, data.acceso_tecnologia,
      data.tiempo_disponible_padres, data.comunicacion_familiar, ahoraDb()]);
  res.status(201).json({ id: insertId, mensaje: "Encuesta registrada. ¡Gracias por su participación!" });
}));

module.exports = router;
