"use strict";
/** Notas (solo el docente de sus cursos), conducta, asistencias y encuestas. */
const { crearEntorno, detalle } = require("./ayuda");

let e;
beforeEach(async () => { e = await crearEntorno(); });
afterEach(() => e.cerrar());

test("corregir nota y conducta", async () => {
  const docente1 = await e.login("docente1@edutrack.pe");
  const docente2 = await e.login("docente2@edutrack.pe");
  const tutor = await e.login("tutor1@edutrack.pe");
  const est = (await e.api.get("/api/estudiantes", tutor)).body[0];
  const notas = (await e.api.get(`/api/notas?estudiante_id=${est.id}`, docente1)).body;
  const mate = notas.find((n) => n.curso === "Matemática");
  expect((await e.api.put(`/api/notas/${mate.id}`, docente1, { valor: 18 })).body.valor).toBe(18);
  expect((await e.api.put(`/api/notas/${mate.id}`, docente1, { valor: "17.5" })).body.valor).toBe(17.5);
  expect((await e.api.put(`/api/notas/${mate.id}`, docente2, { valor: 5 })).status).toBe(403);
  expect((await e.api.put(`/api/notas/${mate.id}`, docente1, { valor: 21 })).status).toBe(422);
  expect((await e.api.put("/api/notas/99999", docente1, { valor: 10 })).status).toBe(404);
  expect((await e.api.put(`/api/notas/${mate.id}`, tutor, { valor: 10 })).status).toBe(403);
  const duplicada = await e.api.post("/api/notas", docente1,
    { estudiante_id: est.id, curso_id: mate.curso_id, bimestre: mate.bimestre, valor: 12 });
  expect(duplicada.status).toBe(409);

  const c1 = await e.api.put("/api/conducta", tutor, { estudiante_id: est.id, bimestre: 2, valor: 2 });
  const c2 = await e.api.put("/api/conducta", tutor,
    { estudiante_id: est.id, bimestre: 2, valor: 1, observacion: "Mejoró su participación" });
  expect(c1.body.id).toBe(c2.body.id); // actualiza, no duplica
  expect(c2.body.observacion).toBe("Mejoró su participación");
  const ficha = (await e.api.get(`/api/estudiantes/${est.id}`, tutor)).body;
  expect(ficha.conducta.map((c) => [c.bimestre, c.valor])).toEqual([[1, ficha.conducta[0].valor], [2, 1]]);
  expect(ficha.asistencia_pct).toBeGreaterThanOrEqual(0);
  expect(ficha.asistencia_pct).toBeLessThanOrEqual(100);
  const padre = await e.login("padre@edutrack.pe");
  expect((await e.api.put("/api/conducta", padre, { estudiante_id: est.id, bimestre: 2, valor: 1 })).status).toBe(403);
  expect((await e.api.put("/api/conducta", tutor, { estudiante_id: est.id, bimestre: 5, valor: 1 })).status).toBe(422);
});

test("RF-02: el promedio bimestral es obligatorio", async () => {
  const tutor = await e.login("tutor1@edutrack.pe");
  const est = (await e.api.get("/api/estudiantes", tutor)).body[0];
  const nota = (await e.api.get(`/api/notas?estudiante_id=${est.id}`, tutor)).body[0];
  for (const email of ["docente1@edutrack.pe", "docente2@edutrack.pe"]) {
    const h = await e.login(email);
    for (const cuerpo of [{}, { valor: null }, { valor: "" }]) {
      const r = await e.api.put(`/api/notas/${nota.id}`, h, cuerpo);
      expect(r.status).toBe(422);
      expect(detalle(r)).toBe("El campo Promedio Bimestral es obligatorio");
    }
  }
});

test("registrar nota nueva: solo cursos propios y del aula del estudiante", async () => {
  const docente1 = await e.login("docente1@edutrack.pe");
  const est = (await e.api.get("/api/estudiantes", await e.login("tutor1@edutrack.pe"))).body[0];
  const cursos = (await e.api.get("/api/cursos", await e.login("director@edutrack.pe"))).body;
  const propio = cursos.find((c) => c.aula_id === est.aula_id && c.nombre === "Matemática");
  const ajeno = cursos.find((c) => c.aula_id === est.aula_id && c.nombre === "Comunicación");
  const otraAula = cursos.find((c) => c.aula_id !== est.aula_id && c.nombre === "Matemática");

  const ok = await e.api.post("/api/notas", docente1, { estudiante_id: est.id, curso_id: propio.id, bimestre: 2, valor: 15 });
  expect(ok.status).toBe(201);
  expect(ok.body).toMatchObject({ curso: "Matemática", bimestre: 2, valor: 15 });
  const r403 = await e.api.post("/api/notas", docente1, { estudiante_id: est.id, curso_id: ajeno.id, bimestre: 2, valor: 15 });
  expect(r403.status).toBe(403);
  const r400 = await e.api.post("/api/notas", docente1, { estudiante_id: est.id, curso_id: otraAula.id, bimestre: 2, valor: 15 });
  expect(r400.status).toBe(400);
  expect((await e.api.post("/api/notas", docente1, { estudiante_id: est.id, curso_id: propio.id, bimestre: 5, valor: 15 })).status).toBe(422);
  expect((await e.api.post("/api/notas", await e.login("director@edutrack.pe"),
    { estudiante_id: est.id, curso_id: propio.id, bimestre: 3, valor: 15 })).status).toBe(403);
});

test("asistencias: registrar, sin duplicados y validación de fecha", async () => {
  const tutor = await e.login("tutor1@edutrack.pe");
  const est = (await e.api.get("/api/estudiantes", tutor)).body[0];
  const r = await e.api.post("/api/asistencias", tutor, { estudiante_id: est.id, fecha: "2026-01-05", presente: false });
  expect(r.status).toBe(201);
  expect(r.body).toMatchObject({ fecha: "2026-01-05", presente: false });
  const porDefecto = await e.api.post("/api/asistencias", tutor, { estudiante_id: est.id, fecha: "2026-01-06" });
  expect(porDefecto.body.presente).toBe(true);
  expect((await e.api.post("/api/asistencias", tutor, { estudiante_id: est.id, fecha: "2026-01-05" })).status).toBe(409);
  expect((await e.api.post("/api/asistencias", tutor, { estudiante_id: est.id, fecha: "2026-02-30" })).status).toBe(422);
  expect((await e.api.post("/api/asistencias", await e.login("padre@edutrack.pe"),
    { estudiante_id: est.id, fecha: "2026-01-07" })).status).toBe(403);
  expect((await e.api.get("/api/asistencias", tutor)).status).toBe(422); // falta estudiante_id
});

test("encuesta sociofamiliar del apoderado", async () => {
  const padre = await e.login("padre@edutrack.pe");
  const hijo = (await e.api.get("/api/estudiantes", padre)).body[0];
  const datos = {
    estudiante_id: hijo.id, horas_estudio: 5, nivel_edu_padres: 2, acceso_tecnologia: true,
    tiempo_disponible_padres: 3, comunicacion_familiar: 3,
  };
  const r = await e.api.post("/api/encuestas", padre, datos);
  expect(r.status).toBe(201);
  expect(r.body.mensaje).toBe("Encuesta registrada. ¡Gracias por su participación!");
  expect((await e.api.post("/api/encuestas", padre, { ...datos, horas_estudio: 99 })).status).toBe(422);
  const otro = (await e.api.get("/api/estudiantes", await e.login("padre2@edutrack.pe"))).body[0];
  expect((await e.api.post("/api/encuestas", padre, { ...datos, estudiante_id: otro.id })).status).toBe(403);
  expect((await e.api.post("/api/encuestas", await e.login("director@edutrack.pe"), datos)).status).toBe(403);
});

test("JSON mal formado: 422", async () => {
  const r = await e.api.post("/api/notas", await e.login("docente1@edutrack.pe")).set("Content-Type", "application/json")
    .send("{no es json");
  expect(r.status).toBe(422);
  expect(r.body.detail[0].type).toBe("json_invalid");
});
