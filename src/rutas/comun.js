"use strict";

/** Envuelve un manejador async para que sus errores lleguen al manejador de errores de Express. */
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const dbDe = (req) => req.app.locals.db;
const mlDe = (req) => req.app.locals.ml;

module.exports = { h, dbDe, mlDe };
