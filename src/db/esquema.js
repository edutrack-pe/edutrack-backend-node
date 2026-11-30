"use strict";
/**
 * Modelo de datos de EduTrack (MySQL / SQLite). Mismas tablas y columnas que el backend original.
 * `crearTablas` solo crea lo que falta (CREATE TABLE IF NOT EXISTS), con reintentos mientras la base arranca.
 */

// [columna, tipo, opciones] · tipos: id, int, float, bool, str:N, date, datetime, text
const TABLAS = [
  ["user", [
    ["id", "id"], ["email", "str:120", { nn: true, unique: true }], ["nombre", "str:120", { nn: true }],
    ["hashed_password", "str:255", { nn: true }], ["rol", "str:10", { nn: true }], ["activo", "bool", { nn: true, def: 1 }],
  ]],
  ["colegio", [["id", "id"], ["nombre", "str:150", { nn: true }]]],
  ["aula", [
    ["id", "id"], ["nombre", "str:50", { nn: true }], ["grado", "int", { nn: true, index: true }],
    ["seccion", "str:5", { nn: true, def: "'A'" }], ["colegio_id", "int", { nn: true, ref: "colegio" }],
    ["tutor_id", "int", { ref: "user" }],
  ]],
  ["estudiante", [
    ["id", "id"], ["codigo", "str:20", { nn: true, unique: true }], ["nombres", "str:100", { nn: true }],
    ["apellidos", "str:100", { nn: true }], ["aula_id", "int", { nn: true, ref: "aula", index: true }],
    ["apoderado_id", "int", { ref: "user" }],
  ]],
  ["curso", [
    ["id", "id"], ["nombre", "str:80", { nn: true }], ["aula_id", "int", { nn: true, ref: "aula", index: true }],
    ["docente_id", "int", { ref: "user" }],
  ]],
  ["nota", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }],
    ["curso_id", "int", { nn: true, ref: "curso", index: true }], ["bimestre", "int", { nn: true }],
    ["valor", "float", { nn: true }],
  ], [["uq_nota_estudiante_curso_bimestre", ["estudiante_id", "curso_id", "bimestre"]]]],
  ["asistencia", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }], ["fecha", "date", { nn: true }],
    ["presente", "bool", { nn: true, def: 1 }],
  ], [["uq_asistencia_estudiante_fecha", ["estudiante_id", "fecha"]]]],
  ["conducta", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }], ["bimestre", "int", { nn: true }],
    ["valor", "int", { nn: true }], ["observacion", "str:255"],
  ], [["uq_conducta_estudiante_bimestre", ["estudiante_id", "bimestre"]]]],
  ["tarea", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }],
    ["curso_id", "int", { nn: true, ref: "curso" }], ["titulo", "str:150", { nn: true }],
    ["fecha_entrega", "date", { nn: true }], ["entregada", "bool", { nn: true, def: 0 }],
  ]],
  ["encuestasociofamiliar", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }],
    ["horas_estudio", "float", { nn: true }], ["nivel_edu_padres", "int", { nn: true }],
    ["acceso_tecnologia", "bool", { nn: true }], ["tiempo_disponible_padres", "int", { nn: true }],
    ["comunicacion_familiar", "int", { nn: true }], ["fecha", "datetime", { nn: true }],
  ]],
  ["prediccion", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }], ["bimestre", "int", { nn: true }],
    ["riesgo", "str:10", { nn: true }], ["probabilidad", "float", { nn: true }], ["factores", "text", { nn: true }],
    ["modelo_version", "str:40"], ["fecha", "datetime", { nn: true, index: true }],
  ]],
  ["pauta", [
    ["id", "id"], ["prediccion_id", "int", { nn: true, ref: "prediccion", index: true }],
    ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }], ["factor", "str:60", { nn: true }],
    ["texto", "str:500", { nn: true }],
  ]],
  ["alerta", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }],
    ["prediccion_id", "int", { ref: "prediccion" }], ["tutor_id", "int", { ref: "user", index: true }],
    ["riesgo", "str:10", { nn: true, def: "'rojo'" }], ["probabilidad", "float"], ["mensaje", "str:300", { nn: true }],
    ["leida", "bool", { nn: true, def: 0 }], ["fecha", "datetime", { nn: true }],
  ]],
  ["actatutoria", [
    ["id", "id"], ["estudiante_id", "int", { nn: true, ref: "estudiante", index: true }],
    ["tutor_id", "int", { nn: true, ref: "user" }], ["fecha", "date", { nn: true }], ["acuerdos", "str:1000", { nn: true }],
    ["compromisos", "str:1000"], ["estado", "str:20", { nn: true, def: "'En Seguimiento'" }],
  ]],
  ["eventocalendario", [
    ["id", "id"], ["aula_id", "int", { nn: true, ref: "aula", index: true }], ["curso_id", "int", { ref: "curso" }],
    ["titulo", "str:150", { nn: true }], ["fecha", "date", { nn: true }],
  ]],
  ["configriesgo", [
    ["id", "id"], ["umbral_amarillo", "float", { nn: true, def: 0.4 }], ["umbral_rojo", "float", { nn: true, def: 0.7 }],
  ]],
  ["auditlog", [
    ["id", "id"], ["user_id", "int", { nn: true, ref: "user" }], ["accion", "str:50", { nn: true }],
    ["recurso", "str:100", { nn: true }], ["fecha", "datetime", { nn: true }],
  ]],
];

function tipoSql(tipo, dialecto) {
  const mysql = dialecto === "mysql";
  if (tipo === "id") return mysql ? "INT NOT NULL AUTO_INCREMENT PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
  if (tipo === "int") return mysql ? "INT" : "INTEGER";
  if (tipo === "float") return mysql ? "DOUBLE" : "REAL";
  if (tipo === "bool") return mysql ? "TINYINT(1)" : "INTEGER";
  if (tipo === "date") return mysql ? "DATE" : "TEXT";
  if (tipo === "datetime") return mysql ? "DATETIME(3)" : "TEXT";
  if (tipo === "text") return "TEXT";
  if (tipo.startsWith("str:")) return mysql ? `VARCHAR(${tipo.slice(4)})` : "TEXT";
  throw new Error(`Tipo desconocido: ${tipo}`);
}

function sentencias(dialecto) {
  const salida = [];
  for (const [tabla, columnas, unicos = []] of TABLAS) {
    const partes = [];
    const indices = [];
    for (const [nombre, tipo, op = {}] of columnas) {
      let def = `\`${nombre}\` ${tipoSql(tipo, dialecto)}`;
      if (op.nn && tipo !== "id") def += " NOT NULL";
      if (op.def !== undefined) def += ` DEFAULT ${op.def}`;
      if (op.unique) def += " UNIQUE";
      partes.push(def);
      if (op.index) indices.push(nombre);
    }
    for (const [nombre, tipo, op = {}] of columnas) {
      if (op.ref && tipo) partes.push(`FOREIGN KEY (\`${nombre}\`) REFERENCES \`${op.ref}\`(\`id\`)`);
    }
    for (const [nombre, cols] of unicos) {
      partes.push(`CONSTRAINT ${nombre} UNIQUE (${cols.map((c) => `\`${c}\``).join(", ")})`);
    }
    if (dialecto === "mysql") {
      for (const c of indices) partes.push(`INDEX ix_${tabla}_${c} (\`${c}\`)`);
      salida.push(`CREATE TABLE IF NOT EXISTS \`${tabla}\` (\n  ${partes.join(",\n  ")}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } else {
      salida.push(`CREATE TABLE IF NOT EXISTS \`${tabla}\` (\n  ${partes.join(",\n  ")}\n)`);
      for (const c of indices) salida.push(`CREATE INDEX IF NOT EXISTS ix_${tabla}_${c} ON \`${tabla}\` (\`${c}\`)`);
    }
  }
  return salida;
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Crea las tablas si no existen. Reintenta mientras la base de datos arranca (MySQL en Docker o RDS). */
async function crearTablas(db, { intentos = 30, espera = 2000 } = {}) {
  for (let intento = 1; intento <= intentos; intento += 1) {
    try {
      for (const sql of sentencias(db.dialecto)) await db.exec(sql);
      return;
    } catch (e) {
      const conexion = ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "PROTOCOL_CONNECTION_LOST"].includes(e.code);
      if (!conexion || intento === intentos) throw e;
      console.warn(`Base de datos no disponible (intento ${intento}/${intentos}); reintentando…`);
      await esperar(espera);
    }
  }
}

/** Solo para pruebas: borra todas las tablas (en orden inverso por las llaves foráneas). */
async function borrarTablas(db) {
  for (const [tabla] of [...TABLAS].reverse()) await db.exec(`DROP TABLE IF EXISTS \`${tabla}\``);
}

module.exports = { crearTablas, borrarTablas, sentencias, TABLAS };
