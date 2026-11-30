"use strict";
/** Orquesta la predicción (HU04): variables → microservicio ML → Predicción + Pautas + Alertas (HU06). */
const { enLista } = require("../db/conexion");
const { HttpError } = require("../errores");
const { ahoraDb, hoy } = require("../fechas");
const { FACTOR_LEGIBLE, generarPautas } = require("./pautas");
const { bool, redondear } = require("./salidas");

const DATOS_INSUFICIENTES = "Datos insuficientes: registre las calificaciones del bimestre actual";

// Valores neutros cuando el apoderado aún no respondió la encuesta.
const POR_DEFECTO_ENCUESTA = {
  horas_estudio: 4.0, nivel_edu_padres: 2, acceso_tecnologia: 1, tiempo_disponible_padres: 2, comunicacion_familiar: 2,
};

async function obtenerConfig(db) {
  let config = await db.get("SELECT * FROM configriesgo WHERE id = 1");
  if (!config) {
    await db.run("INSERT INTO configriesgo (id, umbral_amarillo, umbral_rojo) VALUES (1, 0.4, 0.7)");
    config = await db.get("SELECT * FROM configriesgo WHERE id = 1");
  }
  return config;
}

/** Vector de variables que espera edutrack-ml; null si no hay notas del bimestre. */
async function construirFeatures(db, estudianteId, bimestre) {
  const notas = (await db.all("SELECT valor FROM nota WHERE estudiante_id = ? AND bimestre = ?", [estudianteId, bimestre]))
    .map((f) => f.valor);
  if (!notas.length) return null;

  const { faltas } = await db.get(
    "SELECT COUNT(*) AS faltas FROM asistencia WHERE estudiante_id = ? AND presente = 0", [estudianteId]);
  const conducta = (await db.get(
    "SELECT valor FROM conducta WHERE estudiante_id = ? AND bimestre = ? ORDER BY id DESC LIMIT 1",
    [estudianteId, bimestre]))?.valor ?? 1;
  // Solo cuentan las tareas cuya fecha de entrega ya llegó: una tarea futura aún no es «no entregada».
  const tareas = (await db.all("SELECT entregada FROM tarea WHERE estudiante_id = ? AND fecha_entrega <= ?",
    [estudianteId, hoy()])).map((f) => bool(f.entregada));
  const tareasPct = tareas.length ? tareas.filter(Boolean).length / tareas.length : 1.0;
  const encuesta = await db.get(
    "SELECT * FROM encuestasociofamiliar WHERE estudiante_id = ? ORDER BY fecha DESC, id DESC LIMIT 1", [estudianteId]);
  const socio = encuesta ? {
    horas_estudio: encuesta.horas_estudio,
    nivel_edu_padres: encuesta.nivel_edu_padres,
    acceso_tecnologia: bool(encuesta.acceso_tecnologia) ? 1 : 0,
    tiempo_disponible_padres: encuesta.tiempo_disponible_padres,
    comunicacion_familiar: encuesta.comunicacion_familiar,
  } : POR_DEFECTO_ENCUESTA;

  return {
    promedio: redondear(notas.reduce((a, b) => a + b, 0) / notas.length, 2),
    inasistencias: Number(faltas),
    conducta,
    cursos_desaprobados: notas.filter((n) => n < 11).length,
    tareas_entregadas_pct: redondear(tareasPct, 3),
    ...socio,
  };
}

/** Alerta de riesgo alto. Si ya hay una alerta sin leer del estudiante, la actualiza. Devuelve true si es nueva. */
async function registrarAlerta(tx, est, aula, predId, res) {
  const factores = res.factores.map((f) => FACTOR_LEGIBLE[f] || f).join(", ") || "sin factor dominante";
  // HU06: la frase inicial es la del criterio de aceptación; el detalle va después.
  const mensaje = (`El estudiante ${est.nombres} ${est.apellidos} ha ingresado a nivel de Riesgo Alto. `
    + `Aula ${aula.nombre}, probabilidad ${(res.probabilidad * 100).toFixed(0)}%. Factores: ${factores}.`).slice(0, 300);
  const pendiente = await tx.get("SELECT id FROM alerta WHERE estudiante_id = ? AND leida = 0 LIMIT 1", [est.id]);
  if (pendiente) {
    await tx.run("UPDATE alerta SET prediccion_id = ?, probabilidad = ?, mensaje = ?, tutor_id = ? WHERE id = ?",
      [predId, res.probabilidad, mensaje, aula.tutor_id, pendiente.id]);
    return false;
  }
  await tx.run(
    "INSERT INTO alerta (estudiante_id, prediccion_id, tutor_id, riesgo, probabilidad, mensaje, leida, fecha) VALUES (?, ?, ?, 'rojo', ?, ?, 0, ?)",
    [est.id, predId, aula.tutor_id, res.probabilidad, mensaje, ahoraDb()]);
  return true;
}

async function predecir(db, ml, estudiantes, aulas, bimestre) {
  const config = await obtenerConfig(db);
  const porId = new Map(estudiantes.map((e) => [e.id, e]));
  const solicitudes = [];
  const sinDatos = [];
  for (const est of estudiantes) {
    const features = await construirFeatures(db, est.id, bimestre);
    if (!features) {
      sinDatos.push(est.codigo);
      continue;
    }
    solicitudes.push({
      student_id: est.id, features, umbral_amarillo: config.umbral_amarillo, umbral_rojo: config.umbral_rojo,
    });
  }
  if (!solicitudes.length) throw new HttpError(422, DATOS_INSUFICIENTES); // escenario 02 de HU04: no se llama al ML

  const resultados = await ml.predecirLote(solicitudes);
  return db.transaction(async (tx) => {
    const resumen = { verde: 0, amarillo: 0, rojo: 0 };
    let alertasNuevas = 0;
    let version = null;
    for (const res of resultados) {
      const est = porId.get(res.student_id);
      if (!est) continue;
      version = res.modelo_version ?? null;
      const { insertId } = await tx.run(
        "INSERT INTO prediccion (estudiante_id, bimestre, riesgo, probabilidad, factores, modelo_version, fecha) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [est.id, bimestre, res.riesgo, res.probabilidad, JSON.stringify(res.factores || []), version, ahoraDb()]);
      for (const [factor, texto] of generarPautas(res.factores || [], res.riesgo)) {
        await tx.run("INSERT INTO pauta (prediccion_id, estudiante_id, factor, texto) VALUES (?, ?, ?, ?)",
          [insertId, est.id, factor, texto]);
      }
      if (res.riesgo === "rojo" && await registrarAlerta(tx, est, aulas.get(est.aula_id), insertId, res)) alertasNuevas += 1;
      resumen[res.riesgo] += 1;
    }
    return {
      bimestre, procesados: resultados.length, sin_datos: sinDatos, resumen, alertas_generadas: alertasNuevas,
      modelo_version: version,
    };
  });
}

async function predecirAula(db, ml, aula, bimestre) {
  const estudiantes = await db.all("SELECT * FROM estudiante WHERE aula_id = ?", [aula.id]);
  return { aula_id: aula.id, ...(await predecir(db, ml, estudiantes, new Map([[aula.id, aula]]), bimestre)) };
}

async function predecirEstudiante(db, ml, est, bimestre) {
  const aula = await db.get("SELECT * FROM aula WHERE id = ?", [est.aula_id]);
  await predecir(db, ml, [est], new Map([[aula.id, aula]]), bimestre);
  return ultimaPrediccion(db, est.id);
}

function ultimaPrediccion(db, estudianteId) {
  return db.get("SELECT * FROM prediccion WHERE estudiante_id = ? ORDER BY fecha DESC, id DESC LIMIT 1", [estudianteId]);
}

/** Última predicción de varios estudiantes con una sola consulta (evita N+1 en el panorama y las listas). */
async function ultimasPredicciones(db, ids) {
  if (!ids.length) return new Map();
  const filas = await db.all(
    `SELECT p.* FROM prediccion p JOIN (SELECT estudiante_id, MAX(id) AS max_id FROM prediccion
     WHERE estudiante_id IN ${enLista(ids)} GROUP BY estudiante_id) u ON p.id = u.max_id`, ids);
  return new Map(filas.map((p) => [p.estudiante_id, p]));
}

module.exports = {
  DATOS_INSUFICIENTES, obtenerConfig, construirFeatures, predecirAula, predecirEstudiante, ultimaPrediccion,
  ultimasPredicciones,
};
