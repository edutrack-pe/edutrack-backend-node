"use strict";
/** Utilidades de prueba: app con SQLite en memoria, datos demo reducidos y un ML falso. */
const request = require("supertest");
const { crearApp } = require("../src/app");
const { crearDb } = require("../src/db/conexion");
const { borrarTablas, crearTablas } = require("../src/db/esquema");
const { poblar } = require("../src/seed");

const PASSWORD = "clave-de-prueba-123";
const CFG = { jwtSecret: "secreto-de-prueba", jwtExpiresMinutes: 480, corsOrigins: ["http://localhost:5173"] };

/** Simula edutrack-ml: riesgo según el promedio. */
function mlFalso() {
  const llamadas = [];
  return {
    llamadas,
    async predecirLote(solicitudes) {
      llamadas.push(solicitudes);
      return solicitudes.map((s) => {
        const p = Math.max(0, Math.min(1, (16 - s.features.promedio) / 8));
        const riesgo = p >= s.umbral_rojo ? "rojo" : p >= s.umbral_amarillo ? "amarillo" : "verde";
        return {
          student_id: s.student_id, riesgo, probabilidad: Math.round(p * 1000) / 1000,
          factores: riesgo !== "verde" ? ["promedio", "inasistencias", "tareas_entregadas_pct"] : [],
          modelo_version: "rf-prueba",
        };
      });
    },
    async infoModelo() {
      throw new Error("infoModelo no configurado en esta prueba");
    },
  };
}

const silencioso = { warn() {}, error() {} };

/** Crea un entorno nuevo. Con TEST_DATABASE_URL corre la misma suite sobre MySQL. */
async function crearEntorno({ alumnosPorAula = 6 } = {}) {
  const db = crearDb(process.env.TEST_DATABASE_URL || "sqlite::memory:");
  if (process.env.TEST_DATABASE_URL) await borrarTablas(db);
  await crearTablas(db);
  await poblar(db, PASSWORD, { alumnosPorAula });
  const ml = mlFalso();
  const app = crearApp({ db, cfg: CFG, ml, registrar: silencioso });
  const tokens = new Map();
  const login = async (email) => {
    if (!tokens.has(email)) {
      const r = await request(app).post("/api/auth/login").type("form").send({ username: email, password: PASSWORD });
      if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.body)}`);
      tokens.set(email, { Authorization: `Bearer ${r.body.access_token}` });
    }
    return tokens.get(email);
  };
  const api = {
    get: (ruta, h) => request(app).get(ruta).set(h || {}),
    post: (ruta, h, body) => request(app).post(ruta).set(h || {}).send(body),
    put: (ruta, h, body) => request(app).put(ruta).set(h || {}).send(body),
    patch: (ruta, h, body) => request(app).patch(ruta).set(h || {}).send(body),
  };
  return { app, db, ml, login, api, cerrar: () => db.close() };
}

/** Mensaje de error de la API como texto (string o lista de errores de validación). */
const detalle = (r) => (typeof r.body.detail === "string" ? r.body.detail : r.body.detail.map((e) => e.msg).join(". "));

module.exports = { PASSWORD, CFG, crearEntorno, detalle, mlFalso, silencioso };
