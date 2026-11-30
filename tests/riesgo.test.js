"use strict";
/** HU04 predicción, HU05 panorama, HU06 alertas, RF-09 reporte PDF y RF-10 umbrales. */
const { crearEntorno, detalle } = require("./ayuda");

let e;
beforeEach(async () => { e = await crearEntorno(); });
afterEach(() => e.cerrar());

const MSG_UMBRAL = "El umbral debe ser un valor decimal entre 0.0 y 1.0";
const notasA = (estId, valor) => e.db.run("UPDATE nota SET valor = ? WHERE estudiante_id = ?", [valor, estId]);
const primerAlumno = async (aulaId) =>
  (await e.api.get(`/api/estudiantes?aula_id=${aulaId}`, await e.login("director@edutrack.pe"))).body[0];

test("HU04 escenario 02: sin notas del bimestre no se llama al ML", async () => {
  const r = await e.api.post("/api/predicciones/aula/1?bimestre=3", await e.login("analista@edutrack.pe"));
  expect(r.status).toBe(422);
  expect(r.body.detail).toBe("Datos insuficientes: registre las calificaciones del bimestre actual");
  expect(e.ml.llamadas).toHaveLength(0);
});

test("predicción por aula: resumen, versión y conteo", async () => {
  const r = await e.api.post("/api/predicciones/aula/1", await e.login("analista@edutrack.pe"));
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ aula_id: 1, bimestre: 1, procesados: 6, sin_datos: [], modelo_version: "rf-prueba" });
  const { verde, amarillo, rojo } = r.body.resumen;
  expect(verde + amarillo + rojo).toBe(6);
  expect(e.ml.llamadas[0][0]).toMatchObject({ umbral_amarillo: 0.4, umbral_rojo: 0.7 });
  expect(Object.keys(e.ml.llamadas[0][0].features)).toEqual(expect.arrayContaining(["promedio", "inasistencias"]));
  expect((await e.api.post("/api/predicciones/aula/9999", await e.login("analista@edutrack.pe"))).status).toBe(404);
  expect((await e.api.post("/api/predicciones/aula/2", await e.login("tutor1@edutrack.pe"))).status).toBe(403);
  expect((await e.api.post("/api/predicciones/aula/1", await e.login("docente1@edutrack.pe"))).status).toBe(403);
});

test("predicción individual: la probabilidad sube cuando bajan las notas", async () => {
  const analista = await e.login("analista@edutrack.pe");
  const est = await primerAlumno(1);
  await notasA(est.id, 15);
  const antes = (await e.api.post(`/api/predicciones/estudiante/${est.id}`, analista)).body;
  expect(antes).toMatchObject({ estudiante_id: est.id, modelo_version: "rf-prueba" });
  await notasA(est.id, 6);
  const despues = (await e.api.post(`/api/predicciones/estudiante/${est.id}`, analista)).body;
  expect(despues.probabilidad).toBeGreaterThan(antes.probabilidad);
  expect(despues.riesgo).toBe("rojo");
  const historial = (await e.api.get(`/api/predicciones/estudiante/${est.id}`, analista)).body;
  expect(historial.map((p) => p.id)).toEqual([despues.id, antes.id]);
});

test("HU05: panorama con filtros y alcance del tutor", async () => {
  const director = await e.login("director@edutrack.pe");
  await e.api.post("/api/predicciones/aula/1", director);
  const r = (await e.api.get("/api/dashboard/resumen", director)).body;
  expect(r).toMatchObject({ total_estudiantes: 18, evaluados: 6, sin_calcular: 12 });
  expect(r.verde + r.amarillo + r.rojo).toBe(6);
  const pct = r.porcentajes.verde + r.porcentajes.amarillo + r.porcentajes.rojo;
  expect(pct).toBeGreaterThan(99.8);
  expect(pct).toBeLessThan(100.2);
  expect(r.asistencia_pct).toBeGreaterThan(0);
  expect(r.distribucion_notas.map((d) => d.rango)).toEqual(["0–10", "11–13", "14–16", "17–20"]);
  expect(r.distribucion_notas.reduce((s, d) => s + d.estudiantes, 0)).toBe(18);

  expect((await e.api.get("/api/dashboard/resumen?grado=4", director)).body.total_estudiantes).toBe(6);
  expect((await e.api.get("/api/dashboard/resumen?grado=3&seccion=b", director)).body.aulas.map((a) => a.aula)).toEqual(["3° B"]);
  const tutor = (await e.api.get("/api/dashboard/resumen", await e.login("tutor1@edutrack.pe"))).body;
  expect(tutor.aulas.map((a) => a.aula)).toEqual(["3° A"]);
  expect(tutor.total_estudiantes).toBe(6);
});

test("HU06: alertas sin duplicados, aisladas por tutor y marcables como leídas", async () => {
  const analista = await e.login("analista@edutrack.pe");
  const est = await primerAlumno(1);
  await notasA(est.id, 4);
  const p1 = (await e.api.post("/api/predicciones/aula/1", analista)).body;
  expect(p1.alertas_generadas).toBeGreaterThanOrEqual(1);
  const p2 = (await e.api.post("/api/predicciones/aula/1", analista)).body;
  expect(p2.alertas_generadas).toBe(0); // la alerta sin leer se actualiza, no se duplica

  const tutor1 = await e.login("tutor1@edutrack.pe");
  const alertas = (await e.api.get("/api/alertas", tutor1)).body;
  const mia = alertas.find((a) => a.estudiante_id === est.id);
  expect(alertas.filter((a) => a.estudiante_id === est.id)).toHaveLength(1);
  expect(mia.mensaje.startsWith(`El estudiante ${est.nombres} ${est.apellidos} ha ingresado a nivel de Riesgo Alto.`)).toBe(true);
  expect(mia).toMatchObject({ riesgo: "rojo", leida: false, aula: "3° A" });
  expect(mia.factores.length).toBeGreaterThan(0);
  expect(mia.fecha).toMatch(/Z$/);

  const tutor2 = await e.login("tutor2@edutrack.pe");
  expect((await e.api.get("/api/alertas", tutor2)).body.some((a) => a.id === mia.id)).toBe(false);
  expect((await e.api.get(`/api/alertas/${mia.id}`, tutor2)).status).toBe(404);
  expect((await e.api.patch(`/api/alertas/${mia.id}/leer`, tutor2)).status).toBe(404);
  expect((await e.api.get(`/api/alertas/${mia.id}`, await e.login("director@edutrack.pe"))).status).toBe(200);

  const leida = await e.api.patch(`/api/alertas/${mia.id}/leer`, tutor1);
  expect(leida.body.leida).toBe(true);
  const pendientes = (await e.api.get("/api/alertas?solo_no_leidas=true", tutor1)).body;
  expect(pendientes.some((a) => a.id === mia.id)).toBe(false);
  expect((await e.api.get("/api/alertas/99999", tutor1)).status).toBe(404);
});

test("pautas para la familia sin lenguaje estigmatizante", async () => {
  const analista = await e.login("analista@edutrack.pe");
  const est = await primerAlumno(1);
  await notasA(est.id, 5);
  await e.api.post(`/api/predicciones/estudiante/${est.id}`, analista);
  const ficha = (await e.api.get(`/api/estudiantes/${est.id}`, analista)).body;
  expect(ficha.pautas.length).toBeGreaterThan(0);
  const texto = ficha.pautas.map((p) => p.texto).join(" ").toLowerCase();
  for (const palabra of ["fracas", "flojo", "vago", "incapaz", "burro", "deserci", "problemático"]) {
    expect(texto).not.toContain(palabra);
  }
});

test("RF-10: umbrales de riesgo", async () => {
  const analista = await e.login("analista@edutrack.pe");
  expect((await e.api.get("/api/config/riesgo", await e.login("director@edutrack.pe"))).body)
    .toEqual({ umbral_amarillo: 0.4, umbral_rojo: 0.7 });
  for (const malo of [1.5, -0.1, "abc", true]) {
    const r = await e.api.put("/api/config/riesgo", analista, { umbral_amarillo: malo, umbral_rojo: 0.7 });
    expect(r.status).toBe(422);
    expect(detalle(r)).toBe(MSG_UMBRAL);
  }
  const invertido = await e.api.put("/api/config/riesgo", analista, { umbral_amarillo: 0.8, umbral_rojo: 0.6 });
  expect(invertido.status).toBe(422);
  const ok = await e.api.put("/api/config/riesgo", analista, { umbral_amarillo: "0.3", umbral_rojo: 0.6 });
  expect(ok.body).toEqual({ umbral_amarillo: 0.3, umbral_rojo: 0.6 });
  expect((await e.api.put("/api/config/riesgo", await e.login("director@edutrack.pe"), ok.body)).status).toBe(403);
  await e.api.post("/api/predicciones/aula/1", analista);
  expect(e.ml.llamadas[0][0]).toMatchObject({ umbral_amarillo: 0.3, umbral_rojo: 0.6 });
});

test("RF-09: reporte PDF del aula", async () => {
  const director = await e.login("director@edutrack.pe");
  await e.api.post("/api/predicciones/aula/1", director);
  const r = await e.api.get("/api/reportes/aula/1/pdf", director).buffer(true);
  expect(r.status).toBe(200);
  expect(r.headers["content-type"]).toBe("application/pdf");
  expect(r.headers["content-disposition"]).toBe(
    `inline; filename="reporte_bimestral_${new Date().getUTCFullYear()}_3_a.pdf"`);
  expect(r.body.subarray(0, 5).toString()).toBe("%PDF-");
  expect((await e.api.get("/api/reportes/aula/2/pdf", await e.login("tutor1@edutrack.pe"))).status).toBe(403);
  expect((await e.api.get("/api/reportes/aula/1/pdf", await e.login("analista@edutrack.pe"))).status).toBe(403);

  const aula = await e.db.get("SELECT colegio_id FROM aula WHERE id = 1");
  const { insertId } = await e.db.run("INSERT INTO aula (nombre, grado, seccion, colegio_id) VALUES ('5° C', 5, 'C', ?)",
    [aula.colegio_id]);
  const vacio = await e.api.get(`/api/reportes/aula/${insertId}/pdf`, director);
  expect(vacio.status).toBe(404);
  expect(vacio.body.detail).toBe("No hay datos para generar el documento PDF");
});

test("ficha del modelo publicada por edutrack-ml", async () => {
  e.ml.infoModelo = async () => ({
    version: "rf-v1", fecha_entrenamiento: "2026-11-01", variables_modelo: ["promedio"], umbral_decision: 0.4,
    evaluacion: {
      datos: { filas: 1000 }, validacion_cruzada: { f1: 0.8 },
      prueba: {
        umbral: 0.4, precision: 0.8, recall: 0.85, f1: 0.82, matriz_confusion: [[1, 2], [3, 4]], auc_roc: 0.9, extra: 1,
        con_umbral_alto_0_7: { umbral: 0.7 }, con_umbral_sistema_0_4: { umbral: 0.4 },
      },
      importancia_variables: { a: 0.1, b: 0.6 }, vif: { a: 1.2, b: 3.4 }, metas: {}, cumple_rnf02: true,
    },
  });
  const r = await e.api.get("/api/modelo", await e.login("analista@edutrack.pe"));
  expect(r.status).toBe(200);
  expect(r.body.version).toBe("rf-v1");
  expect(r.body.evaluacion.prueba.extra).toBeUndefined();
  expect(r.body.evaluacion.sensibilidad_umbral.map((s) => s.umbral)).toEqual([0.4, 0.7]);
  expect(r.body.evaluacion.importancia_variables[0]).toEqual({ variable: "b", importancia: 0.6 });
  expect(r.body.evaluacion.vif_maximo).toBe(3.4);
  expect((await e.api.get("/api/modelo", await e.login("tutor1@edutrack.pe"))).status).toBe(403);
});
