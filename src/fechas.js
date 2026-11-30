"use strict";
/**
 * Fechas sin zona («AAAA-MM-DD», día local del servidor, como `date.today()`) y fechas-hora en UTC.
 * En la base, una fecha-hora se guarda como «AAAA-MM-DD hh:mm:ss.mmm» (UTC) y la API la entrega en ISO 8601.
 */

const MS_DIA = 86_400_000;

const dos = (n) => String(n).padStart(2, "0");

function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

function aUtc(fecha) {
  const [a, m, d] = fecha.split("-").map(Number);
  return Date.UTC(a, m - 1, d);
}

function sumarDias(fecha, dias) {
  return new Date(aUtc(fecha) + dias * MS_DIA).toISOString().slice(0, 10);
}

function diasEntre(desde, hasta) {
  return Math.round((aUtc(hasta) - aUtc(desde)) / MS_DIA);
}

/** 0 = lunes … 6 = domingo (como `date.weekday()`). */
function diaSemana(fecha) {
  return (new Date(aUtc(fecha)).getUTCDay() + 6) % 7;
}

/** «dd/mm/aaaa». */
function formatoCorto(fecha) {
  const [a, m, d] = fecha.split("-");
  return `${d}/${m}/${a}`;
}

/** ¿«AAAA-MM-DD» válida (existe en el calendario)? */
function esFechaValida(texto) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

/** Fecha-hora actual para la base (UTC). */
function ahoraDb() {
  return new Date().toISOString().replace("T", " ").replace("Z", "");
}

/** Fecha-hora de la base → ISO 8601 en UTC. */
function aIso(valor) {
  if (valor == null) return null;
  const texto = String(valor).replace(" ", "T");
  return /Z|[+-]\d\d:\d\d$/.test(texto) ? texto : `${texto}Z`;
}

module.exports = { hoy, sumarDias, diasEntre, diaSemana, formatoCorto, esFechaValida, ahoraDb, aIso };
