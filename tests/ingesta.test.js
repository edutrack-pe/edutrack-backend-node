"use strict";
/** HU03 · Carga masiva transaccional de notas y asistencias (CSV y XLSX). */
const ExcelJS = require("exceljs");
const { crearEntorno } = require("./ayuda");
const { hoy, sumarDias } = require("../src/fechas");

const CABECERA_NOTAS = "codigo_estudiante,curso,bimestre,nota\n";

let e;
let docente1;
beforeEach(async () => {
  e = await crearEntorno();
  docente1 = await e.login("docente1@edutrack.pe"); // dicta Matemática y Ciencia y Tecnología en todas las aulas
});
afterEach(() => e.cerrar());

const subir = (h, contenido, nombre = "notas.csv", tipo = "notas") =>
  e.api.post(`/api/ingesta/csv?tipo=${tipo}`, h).attach("archivo", Buffer.from(contenido), nombre);

async function xlsx(filas) {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet("Hoja1");
  filas.forEach((f) => hoja.addRow(f));
  return Buffer.from(await libro.xlsx.writeBuffer());
}

async function notasDe(codigo, bimestre) {
  const est = (await e.api.get("/api/estudiantes", docente1)).body.find((x) => x.codigo === codigo);
  return (await e.api.get(`/api/notas?estudiante_id=${est.id}`, docente1)).body.filter((n) => n.bimestre === bimestre);
}

test("plantillas públicas", async () => {
  expect((await e.api.get("/api/ingesta/plantilla?tipo=notas")).text.startsWith(CABECERA_NOTAS)).toBe(true);
  expect((await e.api.get("/api/ingesta/plantilla?tipo=asistencias")).text.startsWith("codigo_estudiante,fecha,presente")).toBe(true);
  expect((await e.api.get("/api/ingesta/plantilla?tipo=otro")).status).toBe(422);
});

test("CSV válido se importa y se puede consultar", async () => {
  const csv = CABECERA_NOTAS + "A0001,Matemática,2,13\nA0002,Matemática,2,15.5\na0003,Ciencia y Tecnología,2,09\n";
  const r = await subir(docente1, csv);
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ filas: 3, insertados: 3, errores: [] });
  expect((await notasDe("A0001", 2)).map((n) => n.valor)).toEqual([13]);
});

test("CSV con BOM y separador punto y coma", async () => {
  const csv = "﻿codigo_estudiante;curso;bimestre;nota\nA0001;Matemática;2;13\n";
  expect((await subir(docente1, csv)).body).toEqual({ filas: 1, insertados: 1, errores: [] });
});

test("XLSX válido se importa", async () => {
  const contenido = await xlsx([["codigo_estudiante", "curso", "bimestre", "nota"],
    ["A0001", "Matemática", 3, 17], ["A0002", "Ciencia y Tecnología", 3, 12]]);
  const r = await subir(docente1, contenido, "notas_2026.xlsx");
  expect(r.status).toBe(200);
  expect(r.body.insertados).toBe(2);
});

test("HU03 escenario 02: un error en la fila 12 detiene toda la carga", async () => {
  const filas = Array.from({ length: 10 }, (_, i) => `A${String(i + 1).padStart(4, "0")},Matemática,2,${10 + ((i + 1) % 8)}`);
  filas.splice(10, 0, "A0011,Matemática,2,quince");
  const r = await subir(docente1, CABECERA_NOTAS + filas.join("\n") + "\n");
  expect(r.status).toBe(200);
  expect(r.body.insertados).toBe(0);
  expect(r.body.errores).toEqual(["Error en la fila 12: formato de nota inválido"]);
  expect(await notasDe("A0001", 2)).toEqual([]);
});

test.each([
  ["A9999,Matemática,2,10", "el estudiante A9999 no existe"],
  ["A0001,Arte,2,12", "el curso Arte no existe en el aula del estudiante"],
  ["A0001,Matemática,2,25", "la nota debe estar entre 0 y 20"],
  ["A0001,Matemática,9,12", "el bimestre debe estar entre 1 y 4"],
  ["A0001,Matemática,,12", "hay campos obligatorios vacíos"],
  ["A0001,Comunicación,2,14", "no dictas el curso Comunicación en el aula del estudiante"],
  ["A0001,Matemática,1,14", "ya existe la nota de Matemática del bimestre 1 para A0001"],
])("validación por fila: %s", async (fila, mensaje) => {
  const r = await subir(docente1, CABECERA_NOTAS + fila + "\n");
  expect(r.body.errores).toEqual([`Error en la fila 2: ${mensaje}`]);
  expect(r.body.insertados).toBe(0);
});

test("duplicado dentro del archivo y reimportación", async () => {
  const dup = await subir(docente1, CABECERA_NOTAS + "A0001,Matemática,2,13\nA0001,Matemática,2,14\n");
  expect(dup.body.errores).toEqual(["Error en la fila 3: registro duplicado en el archivo (A0001, Matemática, bimestre 2)"]);
  const csv = CABECERA_NOTAS + "A0001,Matemática,2,13\n";
  expect((await subir(docente1, csv)).body.insertados).toBe(1);
  const segunda = (await subir(docente1, csv)).body;
  expect(segunda.insertados).toBe(0);
  expect(segunda.errores[0]).toContain("ya existe la nota");
});

test.each(["notas.docx", "notas.pdf", "notas.xls", "notas"])("formato no permitido: %s", async (nombre) => {
  const r = await subir(docente1, "contenido", nombre);
  expect(r.status).toBe(400);
  expect(r.body.detail).toBe("Formato no permitido, adjunte un archivo CSV o XLSX");
});

test("columnas faltantes, archivo vacío, sin filas y sin archivo", async () => {
  const sinColumnas = await subir(docente1, "col1,col2\n1,2\n");
  expect(sinColumnas.status).toBe(400);
  expect(sinColumnas.body.detail).toContain("Faltan columnas obligatorias");
  expect((await subir(docente1, "")).status).toBe(400);
  expect((await subir(docente1, CABECERA_NOTAS)).status).toBe(400);
  const sinArchivo = await e.api.post("/api/ingesta/csv?tipo=notas", docente1);
  expect(sinArchivo.status).toBe(422);
  expect(sinArchivo.body.detail[0].loc).toEqual(["body", "archivo"]);
});

test("archivo de más de 5 MB: 413", async () => {
  const grande = CABECERA_NOTAS + "A0001,Matemática,2,13\n".repeat(260_000);
  const r = await subir(docente1, grande);
  expect(r.status).toBe(413);
  expect(r.body.detail).toBe("El archivo supera el tamaño máximo de 5 MB");
});

test("asistencias", async () => {
  const ayer = sumarDias(hoy(), -1);
  await e.db.run("DELETE FROM asistencia WHERE fecha = ?", [ayer]); // el seed podría haber registrado ese día
  const asis = `codigo_estudiante,fecha,presente\nA0001,${ayer},0\nA0002,${ayer},sí\n`;
  expect((await subir(docente1, asis, "asistencias.csv", "asistencias")).body).toEqual({ filas: 2, insertados: 2, errores: [] });

  const futura = sumarDias(hoy(), 3);
  const malas = `codigo_estudiante,fecha,presente\nA0001,${ayer},1\nA0003,${futura},1\nA0004,${ayer},tal vez\n`
    + "A0005,31/02/2026,1\n";
  const errores = (await subir(docente1, malas, "a.csv", "asistencias")).body.errores;
  expect(errores).toEqual([
    `Error en la fila 2: ya existe la asistencia del ${ayer} para A0001`,
    "Error en la fila 3: la fecha de asistencia no puede ser futura",
    "Error en la fila 4: el campo presente debe ser 1/0 o sí/no",
    "Error en la fila 5: formato de fecha inválido (use AAAA-MM-DD)",
  ]);
});

test("solo el docente importa", async () => {
  const csv = CABECERA_NOTAS + "A0001,Matemática,2,13\n";
  for (const correo of ["director@edutrack.pe", "analista@edutrack.pe", "tutor1@edutrack.pe", "padre@edutrack.pe"]) {
    expect((await subir(await e.login(correo), csv)).status).toBe(403);
  }
  expect((await subir({}, csv)).status).toBe(401);
});
