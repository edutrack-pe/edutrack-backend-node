"use strict";
/** Configuración por variables de entorno (mismos nombres que el backend original). */
require("dotenv").config({ quiet: true });

const SECRETO_POR_DEFECTO = "cambia-esto-en-produccion";

function lista(valor) {
  return String(valor || "").split(",").map((o) => o.trim()).filter(Boolean);
}

function obtenerConfig() {
  const cfg = {
    // sqlite:./edutrack.db · sqlite::memory: · mysql://usuario:clave@host:3306/edutrack
    databaseUrl: process.env.DATABASE_URL || "sqlite:./edutrack.db",
    // TLS hacia MySQL: ruta del certificado de la CA (en RDS: global-bundle.pem). Vacío = TLS del sistema o sin TLS.
    databaseSslCa: process.env.DATABASE_SSL_CA || "",
    jwtSecret: process.env.JWT_SECRET || SECRETO_POR_DEFECTO,
    jwtExpiresMinutes: Number(process.env.JWT_EXPIRES_MINUTES || 480), // 8 horas de sesión (TB4, HU01)
    mlServiceUrl: process.env.ML_SERVICE_URL || "http://localhost:8001",
    corsOrigins: lista(process.env.CORS_ORIGINS || "http://localhost:5173"),
    seedDefaultPassword: process.env.SEED_DEFAULT_PASSWORD || "",
    port: Number(process.env.PORT || 8000),
    produccion: process.env.NODE_ENV === "production",
  };
  if (cfg.produccion && cfg.jwtSecret === SECRETO_POR_DEFECTO) {
    throw new Error("Define JWT_SECRET en producción: el secreto por defecto no es seguro");
  }
  return cfg;
}

module.exports = { obtenerConfig };
