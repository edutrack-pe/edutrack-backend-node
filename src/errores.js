"use strict";

/** Error HTTP con el formato de respuesta `{ "detail": ... }` que consume el frontend. */
class HttpError extends Error {
  constructor(status, detail, headers = {}) {
    super(typeof detail === "string" ? detail : "Error de validación");
    this.status = status;
    this.detail = detail;
    this.headers = headers;
  }
}

/** 422 con la misma forma que FastAPI: [{ loc, msg, type }]. */
function errorValidacion(errores) {
  return new HttpError(422, errores);
}

/** Restricción de la base de datos (duplicado o referencia inválida) en SQLite o MySQL. */
function esErrorDeIntegridad(e) {
  if (!e) return false;
  if (["ER_DUP_ENTRY", "ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "ER_NO_REFERENCED_ROW"].includes(e.code)) {
    return true;
  }
  return e.code === "ERR_SQLITE_ERROR" && /constraint failed/i.test(e.message || "");
}

module.exports = { HttpError, errorValidacion, esErrorDeIntegridad };
