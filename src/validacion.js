"use strict";
/**
 * Validación de entrada con zod. Los errores se devuelven como 422 con la forma de FastAPI
 * ({ detail: [{ loc, msg, type }] }), que el frontend ya sabe mostrar.
 */
const { z } = require("zod");
const { errorValidacion } = require("./errores");
const { esFechaValida } = require("./fechas");

z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case "invalid_type":
      return { message: issue.received === "undefined" ? "Este campo es obligatorio" : "Tipo de dato inválido" };
    case "too_small":
      if (issue.type === "string") return { message: `Debe tener al menos ${issue.minimum} caracteres` };
      return { message: `Debe ser mayor ${issue.inclusive ? "o igual " : ""}que ${issue.minimum}` };
    case "too_big":
      if (issue.type === "string") return { message: `Debe tener como máximo ${issue.maximum} caracteres` };
      return { message: `Debe ser menor ${issue.inclusive ? "o igual " : ""}que ${issue.maximum}` };
    case "invalid_string":
      return { message: "Formato inválido" };
    case "invalid_enum_value":
      return { message: `Valor no permitido. Use: ${issue.options.join(", ")}` };
    case "invalid_literal":
      return { message: "Valor no permitido" };
    default:
      return { message: ctx.defaultError };
  }
});

const vacio = (v) => v === undefined || v === null;

function conRango(numero, { min, max } = {}) {
  let n = numero;
  if (min !== undefined) n = n.gte(min);
  if (max !== undefined) n = n.lte(max);
  return n;
}

/** Entero (acepta "12" y 12.0, como el modo flexible de Pydantic). */
const entero = (rango) => z.preprocess((v) => {
  if (typeof v === "string" && /^\s*-?\d+\s*$/.test(v)) return Number(v);
  return v;
}, conRango(z.number().int({ message: "Debe ser un número entero" }), rango));

const aNumero = (v) => {
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return v;
};

/** Decimal (acepta "14.5"). */
const decimal = (rango) => z.preprocess(aNumero, conRango(z.number().finite(), rango));

const VERDADERO = new Set(["true", "1", "yes", "on", "t", "y"]);
const FALSO = new Set(["false", "0", "no", "off", "f", "n"]);

/** Booleano (acepta true/false, 1/0 y sus textos). */
const booleano = () => z.preprocess((v) => {
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    if (VERDADERO.has(t)) return true;
    if (FALSO.has(t)) return false;
  }
  if (v === 1 || v === 0) return v === 1;
  return v;
}, z.boolean());

/** Fecha «AAAA-MM-DD». */
const fecha = () => z.preprocess(
  (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T00:00(:00(\.0+)?)?Z?$/.test(v) ? v.slice(0, 10) : v),
  z.string().refine(esFechaValida, { message: "Fecha inválida: use el formato AAAA-MM-DD" }),
);

/** Campo opcional que puede venir como null (valor por defecto: null). */
const opcional = (esquema) => z.preprocess((v) => (vacio(v) ? null : v), esquema.nullable());

function aErrores(error, origen) {
  return error.issues.map((i) => ({ loc: [origen, ...i.path], msg: i.message, type: i.code }));
}

/** Valida `datos` y devuelve el valor ya transformado; si falla, lanza 422. */
function validar(esquema, datos, origen = "body") {
  const r = esquema.safeParse(datos === undefined ? {} : datos);
  if (!r.success) throw errorValidacion(aErrores(r.error, origen));
  return r.data;
}

/** Parámetro de ruta entero (p. ej. /estudiantes/{estudiante_id}). */
function paramEntero(req, nombre) {
  const valor = req.params[nombre];
  if (!/^-?\d+$/.test(valor)) {
    throw errorValidacion([{ loc: ["path", nombre], msg: "Debe ser un número entero", type: "int_parsing" }]);
  }
  return Number(valor);
}

module.exports = { z, entero, decimal, aNumero, booleano, fecha, opcional, validar, paramEntero };
