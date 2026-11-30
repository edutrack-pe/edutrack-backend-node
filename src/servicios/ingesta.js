"use strict";
/**
 * Carga masiva de notas y asistencias desde CSV/Excel (RF-03, HU03) con plantilla fija.
 * La carga es transaccional: primero se validan TODAS las filas y, si alguna tiene un error, no se inserta
 * ningún registro (escenario 02 de HU03).
 */
const { parse } = require("csv-parse/sync");
const ExcelJS = require("exceljs");
const { HttpError } = require("../errores");
const { esFechaValida, hoy } = require("../fechas");

const PLANTILLAS = {
  notas: ["codigo_estudiante", "curso", "bimestre", "nota"],
  asistencias: ["codigo_estudiante", "fecha", "presente"],
};
const FORMATO_NO_PERMITIDO = "Formato no permitido, adjunte un archivo CSV o XLSX";
const MAX_FILAS = 5000;
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const SI = new Set(["1", "si", "sí", "true", "p", "presente"]);
const NO = new Set(["0", "no", "false", "f", "falta", "ausente"]);

/** Separador más frecuente de la cabecera: «,», «;» o tabulación. */
function detectarSeparador(texto) {
  const cabecera = texto.split(/\r?\n/, 1)[0];
  const cuenta = (s) => cabecera.split(s).length - 1;
  return [",", ";", "\t"].reduce((mejor, s) => (cuenta(s) > cuenta(mejor) ? s : mejor), ",");
}

function texto(valor) {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === "object" && "result" in valor) return texto(valor.result); // celda con fórmula
  if (typeof valor === "object" && "richText" in valor) return valor.richText.map((t) => t.text).join("");
  return String(valor);
}

async function leerXlsx(contenido) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(contenido);
  const hoja = libro.worksheets[0];
  if (!hoja) return { columnas: [], filas: [] };
  const matriz = [];
  hoja.eachRow({ includeEmpty: true }, (fila, numero) => {
    const valores = [];
    for (let c = 1; c <= hoja.columnCount; c += 1) valores.push(texto(fila.getCell(c).value));
    matriz[numero - 1] = valores;
  });
  const [cabecera = [], ...resto] = matriz;
  return { columnas: cabecera.map((c) => c ?? ""), filas: resto.map((f) => f || []) };
}

function leerCsv(contenido) {
  const textoPlano = contenido.toString("utf8").replace(/^\uFEFF/, "");
  const registros = parse(textoPlano, {
    delimiter: detectarSeparador(textoPlano), relax_column_count: true, skip_empty_lines: true, trim: false,
  });
  const [cabecera = [], ...filas] = registros;
  return { columnas: cabecera, filas };
}

/** Devuelve { columnas, filas } con las filas como textos (o null si la celda está vacía). */
async function leerArchivo(nombre, contenido) {
  const n = (nombre || "").toLowerCase();
  if (!n.endsWith(".csv") && !n.endsWith(".xlsx")) throw new HttpError(400, FORMATO_NO_PERMITIDO);
  if (!contenido || !contenido.length) throw new HttpError(400, "El archivo está vacío");
  let tabla;
  try {
    tabla = n.endsWith(".xlsx") ? await leerXlsx(contenido) : leerCsv(contenido);
  } catch (e) {
    throw new HttpError(400, `No se pudo leer el archivo: ${e.message}`);
  }
  if (!tabla.columnas.length) throw new HttpError(400, "No se pudo leer el archivo: no tiene columnas");
  if (tabla.filas.length > MAX_FILAS) throw new HttpError(400, `El archivo supera el máximo de ${MAX_FILAS} filas`);
  return tabla;
}

const vacio = (v) => v === null || v === undefined || String(v).trim() === "";

/** Fecha de asistencia: AAAA-MM-DD, AAAA/MM/DD o MM/DD/AAAA (como pandas con dayfirst=False). */
function leerFecha(valor) {
  const t = String(valor).trim().replace(/[T ]00:00(:00(\.0+)?)?Z?$/, "");
  let m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  let fecha = m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null;
  if (!fecha) {
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) fecha = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return fecha && esFechaValida(fecha) ? fecha : null;
}

/** Valida todas las filas y solo inserta si no hay errores. Con `docenteId`, solo cursos de ese docente. */
async function importar(db, tipo, tabla, docenteId = null) {
  const columnas = PLANTILLAS[tipo];
  const cabecera = tabla.columnas.map((c) => String(c).trim().toLowerCase());
  const faltantes = columnas.filter((c) => !cabecera.includes(c));
  if (faltantes.length) {
    throw new HttpError(400,
      `Faltan columnas obligatorias: ${faltantes.join(", ")}. Use la plantilla: ${columnas.join(", ")}`);
  }
  const posicion = Object.fromEntries(columnas.map((c) => [c, cabecera.indexOf(c)]));
  // Fila de la hoja (1 = cabecera); se descartan las filas totalmente vacías, sin renumerar.
  const filas = tabla.filas.map((valores, i) => ({ n: i + 2, valores }))
    .filter(({ valores }) => valores.some((v) => !vacio(v)));
  if (!filas.length) throw new HttpError(400, "El archivo no tiene filas de datos");

  const estudiantes = new Map((await db.all("SELECT * FROM estudiante")).map((e) => [e.codigo, e]));
  const cursos = await db.all("SELECT * FROM curso");
  const aulasDocente = new Set(cursos.filter((c) => c.docente_id === docenteId).map((c) => c.aula_id));
  const errores = [];
  const registros = [];
  const vistos = new Set();

  for (const { n, valores } of filas) {
    const error = (t) => errores.push(`Error en la fila ${n}: ${t}`);
    const campo = (c) => valores[posicion[c]];
    if (columnas.some((c) => vacio(campo(c)))) {
      error("hay campos obligatorios vacíos");
      continue;
    }
    const codigo = String(campo("codigo_estudiante")).trim().toUpperCase();
    const est = estudiantes.get(codigo);
    if (!est) {
      error(`el estudiante ${codigo} no existe`);
      continue;
    }

    if (tipo === "notas") {
      const nombreCurso = String(campo("curso")).trim();
      const curso = cursos.find((c) => c.aula_id === est.aula_id && c.nombre === nombreCurso);
      if (!curso) {
        error(`el curso ${nombreCurso} no existe en el aula del estudiante`);
        continue;
      }
      if (docenteId !== null && curso.docente_id !== docenteId) {
        error(`no dictas el curso ${curso.nombre} en el aula del estudiante`);
        continue;
      }
      const textoNota = String(campo("nota")).trim().replace(",", ".");
      const valor = Number(textoNota);
      if (textoNota === "" || Number.isNaN(valor)) {
        error("formato de nota inválido");
        continue;
      }
      if (valor < 0 || valor > 20) {
        error("la nota debe estar entre 0 y 20");
        continue;
      }
      const numeroBimestre = Number(String(campo("bimestre")).trim());
      if (Number.isNaN(numeroBimestre)) {
        error("formato de bimestre inválido");
        continue;
      }
      const bimestre = Math.trunc(numeroBimestre);
      if (bimestre < 1 || bimestre > 4) {
        error("el bimestre debe estar entre 1 y 4");
        continue;
      }
      const clave = `${est.id}|${curso.id}|${bimestre}`;
      if (vistos.has(clave)) {
        error(`registro duplicado en el archivo (${codigo}, ${curso.nombre}, bimestre ${bimestre})`);
        continue;
      }
      const existente = await db.get("SELECT id FROM nota WHERE estudiante_id = ? AND curso_id = ? AND bimestre = ?",
        [est.id, curso.id, bimestre]);
      if (existente) {
        error(`ya existe la nota de ${curso.nombre} del bimestre ${bimestre} para ${codigo}`);
        continue;
      }
      vistos.add(clave);
      registros.push([est.id, curso.id, bimestre, Math.round(valor * 100) / 100]);
    } else {
      if (docenteId !== null && !aulasDocente.has(est.aula_id)) {
        error(`no dictas cursos en el aula de ${codigo}`);
        continue;
      }
      const presente = String(campo("presente")).trim().toLowerCase();
      if (!SI.has(presente) && !NO.has(presente)) {
        error("el campo presente debe ser 1/0 o sí/no");
        continue;
      }
      const fecha = leerFecha(campo("fecha"));
      if (!fecha) {
        error("formato de fecha inválido (use AAAA-MM-DD)");
        continue;
      }
      if (fecha > hoy()) {
        error("la fecha de asistencia no puede ser futura");
        continue;
      }
      const clave = `${est.id}|${fecha}`;
      if (vistos.has(clave)) {
        error(`registro duplicado en el archivo (${codigo}, ${fecha})`);
        continue;
      }
      if (await db.get("SELECT id FROM asistencia WHERE estudiante_id = ? AND fecha = ?", [est.id, fecha])) {
        error(`ya existe la asistencia del ${fecha} para ${codigo}`);
        continue;
      }
      vistos.add(clave);
      registros.push([est.id, fecha, SI.has(presente) ? 1 : 0]);
    }
  }

  if (errores.length) return { filas: filas.length, insertados: 0, errores };

  await db.transaction(async (tx) => {
    const sql = tipo === "notas"
      ? "INSERT INTO nota (estudiante_id, curso_id, bimestre, valor) VALUES (?, ?, ?, ?)"
      : "INSERT INTO asistencia (estudiante_id, fecha, presente) VALUES (?, ?, ?)";
    for (const r of registros) await tx.run(sql, r);
  });
  return { filas: filas.length, insertados: registros.length, errores: [] };
}

module.exports = { PLANTILLAS, FORMATO_NO_PERMITIDO, MAX_BYTES, leerArchivo, importar };
