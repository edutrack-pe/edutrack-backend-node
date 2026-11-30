"use strict";
/** RF-08 actas de tutoría, calendario, RF-11 tareas y avisos preventivos al apoderado. */
const { crearEntorno, detalle } = require("./ayuda");
const { hoy, sumarDias } = require("../src/fechas");

let e;
beforeEach(async () => { e = await crearEntorno(); });
afterEach(() => e.cerrar());

test("RF-08: actas de tutoría", async () => {
  const tutor = await e.login("tutor1@edutrack.pe");
  const est = (await e.api.get("/api/estudiantes", tutor)).body[0];
  for (const acuerdos of ["", "   ", "ok", undefined]) {
    const r = await e.api.post("/api/actas", tutor, { estudiante_id: est.id, fecha: "2026-05-10", acuerdos });
    expect(r.status).toBe(422);
    expect(detalle(r)).toBe("Complete la descripción de los acuerdos antes de guardar");
  }
  const acta = await e.api.post("/api/actas", tutor,
    { estudiante_id: est.id, fecha: "2026-05-10", acuerdos: "  Reforzar   lectura en casa ", compromisos: "Revisar agenda" });
  expect(acta.status).toBe(201);
  expect(acta.body).toMatchObject({ acuerdos: "Reforzar lectura en casa", estado: "En Seguimiento", fecha: "2026-05-10" });

  const cambio = await e.api.patch(`/api/actas/${acta.body.id}/estado`, tutor, { estado: "Cumplido" });
  expect(cambio.body.estado).toBe("Cumplido");
  expect((await e.api.patch(`/api/actas/${acta.body.id}/estado`, tutor, { estado: "Otro" })).status).toBe(422);
  expect((await e.api.patch("/api/actas/9999/estado", tutor, { estado: "Cumplido" })).status).toBe(404);
  expect((await e.api.patch(`/api/actas/${acta.body.id}/estado`, await e.login("tutor2@edutrack.pe"),
    { estado: "En Seguimiento" })).status).toBe(403);

  const lista = (await e.api.get(`/api/actas?estudiante_id=${est.id}`, await e.login("director@edutrack.pe"))).body;
  expect(lista.map((a) => a.id)).toEqual([acta.body.id]);
  expect((await e.api.post("/api/actas", await e.login("director@edutrack.pe"),
    { estudiante_id: est.id, fecha: "2026-05-10", acuerdos: "Acuerdo válido" })).status).toBe(403);
  expect((await e.api.get(`/api/actas?estudiante_id=${est.id}`, await e.login("padre@edutrack.pe"))).status).toBe(403);
});

test("calendario por aula, próximos 8 días y registro", async () => {
  const docente = await e.login("docente1@edutrack.pe");
  const manana = sumarDias(hoy(), 1);
  const nuevo = await e.api.post("/api/calendario", docente, { aula_id: 1, titulo: "Práctica calificada", fecha: manana });
  expect(nuevo.status).toBe(201);
  expect(nuevo.body).toMatchObject({ aula_id: 1, curso_id: null, fecha: manana, dias_restantes: 1 });
  expect((await e.api.post("/api/calendario", docente, { aula_id: 1, titulo: "X", fecha: "2026-13-01" })).status).toBe(422);
  expect((await e.api.post("/api/calendario", await e.login("tutor1@edutrack.pe"),
    { aula_id: 2, titulo: "X", fecha: manana })).status).toBe(403);
  expect((await e.api.post("/api/calendario", await e.login("padre@edutrack.pe"),
    { aula_id: 1, titulo: "X", fecha: manana })).status).toBe(403);

  const proximos = (await e.api.get("/api/calendario?proximos=true", docente)).body;
  expect(proximos.some((x) => x.id === nuevo.body.id)).toBe(true);
  for (const ev of proximos) {
    expect(ev.dias_restantes).toBeGreaterThanOrEqual(0);
    expect(ev.dias_restantes).toBeLessThanOrEqual(8);
  }
  const padre = (await e.api.get("/api/calendario", await e.login("padre@edutrack.pe"))).body;
  expect(new Set(padre.map((x) => x.aula_id))).toEqual(new Set([1]));
  expect((await e.api.get("/api/calendario?aula_id=2", await e.login("tutor1@edutrack.pe"))).body).toEqual([]);
});

test("RF-11: tareas y su entrega", async () => {
  const padre = await e.login("padre@edutrack.pe");
  const hijo = (await e.api.get("/api/estudiantes", padre)).body[0];
  const tareas = (await e.api.get(`/api/tareas?estudiante_id=${hijo.id}`, padre)).body;
  expect(tareas.length).toBeGreaterThan(0);
  expect(tareas.some((t) => t.dias_restantes > 0)).toBe(true);
  const mate = tareas.find((t) => t.curso === "Matemática");

  const docente1 = await e.login("docente1@edutrack.pe");
  const r = await e.api.patch(`/api/tareas/${mate.id}/entrega`, docente1, { entregada: false });
  expect(r.body).toMatchObject({ id: mate.id, entregada: false, curso: "Matemática" });
  const pendientes = (await e.api.get(`/api/tareas?estudiante_id=${hijo.id}&solo_pendientes=true`, padre)).body;
  expect(pendientes.every((t) => !t.entregada)).toBe(true);
  expect(pendientes.some((t) => t.id === mate.id)).toBe(true);

  const r403 = await e.api.patch(`/api/tareas/${mate.id}/entrega`, await e.login("docente2@edutrack.pe"), { entregada: true });
  expect(r403.status).toBe(403);
  expect(r403.body.detail).toBe("Solo puedes actualizar tareas de tus cursos");
  expect((await e.api.patch("/api/tareas/99999/entrega", docente1, { entregada: true })).status).toBe(404);
  expect((await e.api.patch(`/api/tareas/${mate.id}/entrega`, docente1, { entregada: "quizá" })).status).toBe(422);
  const otro = (await e.api.get("/api/estudiantes", await e.login("padre2@edutrack.pe"))).body[0];
  expect((await e.api.get(`/api/tareas?estudiante_id=${otro.id}`, padre)).status).toBe(403);
});

test("RF-11: avisos preventivos para el apoderado", async () => {
  const padre = await e.login("padre@edutrack.pe");
  const hijo = (await e.api.get("/api/estudiantes", padre)).body[0];
  const nombre = hijo.nombres.split(/\s+/)[0];
  await e.api.post("/api/calendario", await e.login("docente1@edutrack.pe"),
    { aula_id: hijo.aula_id, titulo: "Examen de fracciones", fecha: hoy() });

  const avisos = (await e.api.get("/api/avisos", padre)).body;
  expect(avisos.length).toBeGreaterThan(0);
  const examen = avisos.find((a) => a.titulo === "Examen de fracciones");
  const [a, m, d] = hoy().split("-");
  expect(examen.mensaje).toBe(`Aviso preventivo: «Examen de fracciones» de ${nombre} es hoy (${d}/${m}/${a}).`);
  for (const aviso of avisos) {
    expect(aviso.estudiante_id).toBe(hijo.id);
    expect(aviso.dias_restantes).toBeGreaterThanOrEqual(0);
    expect(aviso.dias_restantes).toBeLessThanOrEqual(8);
    expect(aviso.mensaje).toMatch(aviso.tipo === "tarea" ? /^Tarea pendiente: «.+» de \S+ vence / : /^Aviso preventivo: «/);
  }
  const fechas = avisos.map((x) => x.fecha);
  expect([...fechas].sort()).toEqual(fechas);
  expect((await e.api.get("/api/avisos", await e.login("tutor1@edutrack.pe"))).status).toBe(403);
});
