"use strict";
/** Punto de entrada: crea las tablas que falten y levanta la API. */
const { crearApp } = require("./app");
const { obtenerConfig } = require("./config");
const { crearDb } = require("./db/conexion");
const { crearTablas } = require("./db/esquema");
const { crearClienteMl } = require("./servicios/ml");

async function main() {
  const cfg = obtenerConfig();
  const db = crearDb(cfg.databaseUrl, cfg.databaseSslCa);
  await crearTablas(db);
  const app = crearApp({ db, cfg, ml: crearClienteMl(cfg.mlServiceUrl) });
  const servidor = app.listen(cfg.port, () => console.log(`EduTrack API escuchando en el puerto ${cfg.port}`));
  const cerrar = () => servidor.close(() => db.close().finally(() => process.exit(0)));
  process.on("SIGTERM", cerrar);
  process.on("SIGINT", cerrar);
}

main().catch((e) => {
  console.error("No se pudo iniciar la API:", e.message);
  process.exit(1);
});
