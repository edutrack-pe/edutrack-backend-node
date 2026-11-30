"use strict";
/** Convierte filas de la base en las respuestas de la API (booleanos, JSON y fechas ISO). */
const { aIso } = require("../fechas");

const bool = (v) => v === true || v === 1 || v === "1";

/** Redondeo a `d` decimales. */
const redondear = (v, d) => Number(Number(v).toFixed(d));

function estudianteOut(e, pred = null) {
  return {
    id: e.id, codigo: e.codigo, nombres: e.nombres, apellidos: e.apellidos, aula_id: e.aula_id,
    apoderado_id: e.apoderado_id ?? null,
    riesgo: pred ? pred.riesgo : null, probabilidad: pred ? pred.probabilidad : null,
  };
}

function prediccionOut(p) {
  return {
    id: p.id, estudiante_id: p.estudiante_id, bimestre: p.bimestre, riesgo: p.riesgo, probabilidad: p.probabilidad,
    factores: typeof p.factores === "string" ? JSON.parse(p.factores) : p.factores || [],
    modelo_version: p.modelo_version ?? null, fecha: aIso(p.fecha),
  };
}

function notaOut(n) {
  return {
    id: n.id, estudiante_id: n.estudiante_id, curso_id: n.curso_id, bimestre: n.bimestre, valor: n.valor,
    curso: n.curso ?? null,
  };
}

function conductaOut(c) {
  return { id: c.id, estudiante_id: c.estudiante_id, bimestre: c.bimestre, valor: c.valor, observacion: c.observacion ?? null };
}

function asistenciaOut(a) {
  return { id: a.id, estudiante_id: a.estudiante_id, fecha: a.fecha, presente: bool(a.presente) };
}

function actaOut(a) {
  return {
    id: a.id, estudiante_id: a.estudiante_id, tutor_id: a.tutor_id, fecha: a.fecha, acuerdos: a.acuerdos,
    compromisos: a.compromisos ?? null, estado: a.estado,
  };
}

const aulaOut = (a) => ({ id: a.id, nombre: a.nombre, grado: a.grado, seccion: a.seccion, tutor_id: a.tutor_id ?? null });
const cursoOut = (c) => ({ id: c.id, nombre: c.nombre, aula_id: c.aula_id, docente_id: c.docente_id ?? null });

module.exports = {
  bool, redondear, estudianteOut, prediccionOut, notaOut, conductaOut, asistenciaOut, actaOut, aulaOut, cursoOut,
};
