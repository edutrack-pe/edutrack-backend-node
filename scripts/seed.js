"use strict";
/**
 * Carga datos de demostración: 1 colegio, 3 aulas, 90 estudiantes y 1 usuario por rol.
 * Uso:  npm run seed   (la contraseña de los usuarios demo se toma de SEED_DEFAULT_PASSWORD)
 */
const { obtenerConfig } = require("../src/config");
const { crearDb } = require("../src/db/conexion");
const { crearTablas } = require("../src/db/esquema");
const { USUARIOS, poblar } = require("../src/seed");

async function main() {
  const cfg = obtenerConfig();
  if (cfg.seedDefaultPassword.length < 8) {
    console.error("Define SEED_DEFAULT_PASSWORD (mínimo 8 caracteres) en el archivo .env");
    process.exit(1);
  }
  const db = crearDb(cfg.databaseUrl, cfg.databaseSslCa);
  try {
    await crearTablas(db);
    console.log(await poblar(db, cfg.seedDefaultPassword));
    console.log("Usuarios demo:", USUARIOS.map(([e, , r]) => `${e} (${r})`).join(", "));
  } finally {
    await db.close();
  }
}

main().catch((e) => {
  console.error("No se pudo cargar el seed:", e.message);
  process.exit(1);
});
