"use strict";
/** API REST de EduTrack (Express): seguimiento académico y alerta temprana del riesgo de desaprobación/deserción. */
const cors = require("cors");
const express = require("express");
const helmet = require("helmet");
const { HttpError, esErrorDeIntegridad } = require("./errores");

/**
 * Crea la aplicación. `db` es la conexión (ver db/conexion.js), `cfg` la configuración y `ml` el cliente del
 * microservicio de predicción (las pruebas inyectan uno falso).
 */
function crearApp({ db, cfg, ml, registrar = console }) {
  const app = express();
  app.locals.db = db;
  app.locals.cfg = cfg;
  app.locals.ml = ml;

  app.disable("x-powered-by");
  app.set("trust proxy", true); // detrás de Nginx o del proxy de la nube (cabeceras X-Forwarded-*)
  // La API la consume un frontend de otro origen (Vercel): se permite leer sus respuestas vía CORS.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: cfg.corsOrigins, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  for (const r of ["auth", "estudiantes", "academico", "riesgo", "tutoria"]) {
    app.use("/api", require(`./rutas/${r}`));
  }

  app.use((_req, _res, next) => next(new HttpError(404, "Not Found")));

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).set(err.headers).json({ detail: err.detail });
    }
    if (err.type === "entity.parse.failed") {
      return res.status(422).json({ detail: [{ loc: ["body"], msg: "JSON inválido", type: "json_invalid" }] });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ detail: "El contenido supera el tamaño máximo permitido" });
    }
    if (esErrorDeIntegridad(err)) {
      registrar.warn(`Violación de integridad: ${err.message}`);
      return res.status(409).json({ detail: "El registro ya existe o hace referencia a datos inexistentes" });
    }
    // Nunca se expone la traza al cliente; se registra en el log del servidor.
    registrar.error("Error no controlado", err);
    return res.status(500).json({ detail: "Ocurrió un error interno. Intente nuevamente." });
  });

  return app;
}

module.exports = { crearApp };
