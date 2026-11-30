"use strict";
/**
 * Reglas de visibilidad por rol (RBAC a nivel de datos).
 * - director / analista: todo el colegio
 * - tutor: estudiantes de las aulas que tutorea
 * - docente: estudiantes de las aulas donde dicta algún curso
 * - padre: solo sus hijos (apoderado_id)
 */
const { HttpError } = require("../errores");
const { ahoraDb } = require("../fechas");

const MSG_FUERA_DE_TUTORIA = "No tiene permisos para modificar alumnos fuera de su tutoría";

/** Ids de aulas visibles; null = todas. */
async function aulasVisibles(db, user) {
  if (user.rol === "director" || user.rol === "analista") return null;
  if (user.rol === "tutor") return (await db.all("SELECT id FROM aula WHERE tutor_id = ?", [user.id])).map((f) => f.id);
  if (user.rol === "docente") {
    return (await db.all("SELECT DISTINCT aula_id FROM curso WHERE docente_id = ?", [user.id])).map((f) => f.aula_id);
  }
  return (await db.all("SELECT DISTINCT aula_id FROM estudiante WHERE apoderado_id = ?", [user.id])).map((f) => f.aula_id);
}

async function puedeVerEstudiante(db, user, est) {
  if (user.rol === "padre") return est.apoderado_id === user.id;
  const aulas = await aulasVisibles(db, user);
  return aulas === null || aulas.includes(est.aula_id);
}

async function obtenerEstudiante(db, user, estudianteId) {
  const est = await db.get("SELECT * FROM estudiante WHERE id = ?", [estudianteId]);
  if (!est) throw new HttpError(404, "Estudiante no encontrado");
  if (!(await puedeVerEstudiante(db, user, est))) throw new HttpError(403, "No tienes acceso a este estudiante");
  return est;
}

/** Como `obtenerEstudiante`, pero para modificaciones: el tutor recibe el mensaje del escenario RF-02. */
async function obtenerEstudianteEditable(db, user, estudianteId) {
  try {
    return await obtenerEstudiante(db, user, estudianteId);
  } catch (e) {
    if (e instanceof HttpError && e.status === 403 && user.rol === "tutor") throw new HttpError(403, MSG_FUERA_DE_TUTORIA);
    throw e;
  }
}

async function verificarAula(db, user, aulaId) {
  const aula = await db.get("SELECT * FROM aula WHERE id = ?", [aulaId]);
  if (!aula) throw new HttpError(404, "Aula no encontrada");
  const aulas = await aulasVisibles(db, user);
  if (aulas !== null && !aulas.includes(aulaId)) throw new HttpError(403, "No tienes acceso a esta aula");
  return aula;
}

/** Registro de accesos a datos de menores (Ley N.° 29733). */
async function auditar(db, user, accion, recurso) {
  await db.run("INSERT INTO auditlog (user_id, accion, recurso, fecha) VALUES (?, ?, ?, ?)",
    [user.id, accion, recurso, ahoraDb()]);
}

module.exports = {
  MSG_FUERA_DE_TUTORIA, aulasVisibles, obtenerEstudiante, obtenerEstudianteEditable, verificarAula, auditar,
};
