"use strict";
/** HU02 · Registro, edición y ficha del estudiante; HU07 · portal familiar aislado; RF-02. */
const { crearEntorno, detalle } = require("./ayuda");

let e;
beforeEach(async () => { e = await crearEntorno(); });
afterEach(() => e.cerrar());

const aulas = async (h) => (await e.api.get("/api/aulas", h)).body;

test("registrar, editar y persistir un estudiante", async () => {
  const director = await e.login("director@edutrack.pe");
  const [a1, a2] = await aulas(director);
  const padre2 = (await e.api.get("/api/apoderados", director)).body.find((a) => a.email === "padre2@edutrack.pe");
  const nuevo = await e.api.post("/api/estudiantes", director, {
    codigo: " b0101 ", nombres: "  Sintético ", apellidos: "Prueba   Demo", aula_id: a1.id,
  });
  expect(nuevo.status).toBe(201);
  expect([nuevo.body.codigo, nuevo.body.nombres, nuevo.body.apellidos]).toEqual(["B0101", "Sintético", "Prueba Demo"]);
  expect(nuevo.body.riesgo).toBeNull();

  const editado = await e.api.put(`/api/estudiantes/${nuevo.body.id}`, director, {
    nombres: "Sintética", apellidos: "Prueba Demo", aula_id: a2.id, apoderado_id: padre2.id,
  });
  expect(editado.status).toBe(200);
  const ficha = (await e.api.get(`/api/estudiantes/${nuevo.body.id}`, await e.login("analista@edutrack.pe"))).body;
  expect(ficha.estudiante).toMatchObject({ nombres: "Sintética", aula_id: a2.id, apoderado_id: padre2.id });
  const hijos = (await e.api.get("/api/estudiantes", await e.login("padre2@edutrack.pe"))).body;
  expect(hijos.map((h) => h.id)).toContain(nuevo.body.id);
  const auditoria = await e.db.all("SELECT accion FROM auditlog ORDER BY id");
  expect(auditoria.map((x) => x.accion)).toEqual(expect.arrayContaining(["crear_estudiante", "editar_estudiante", "ver_ficha"]));
});

test.each([
  [{ codigo: "A0001" }, 409],
  [{ codigo: "123" }, 422],
  [{ nombres: "   " }, 422],
  [{ nombres: "A" }, 422],
  [{ aula_id: 9999 }, 404],
  [{ apoderado_id: 1 }, 422], // el usuario 1 es el director, no un apoderado
  [{ aula_id: "x" }, 422],
])("validaciones de registro %j → %i", async (cambios, estado) => {
  const director = await e.login("director@edutrack.pe");
  const datos = { codigo: "C0001", nombres: "Ana", apellidos: "Demo", aula_id: (await aulas(director))[0].id };
  expect((await e.api.post("/api/estudiantes", director, { ...datos, ...cambios })).status).toBe(estado);
});

test("nombre con solo espacios: «Este campo es obligatorio»", async () => {
  const director = await e.login("director@edutrack.pe");
  const r = await e.api.post("/api/estudiantes", director,
    { codigo: "C0002", nombres: "   ", apellidos: "Demo", aula_id: (await aulas(director))[0].id });
  expect(r.body.detail[0]).toEqual({ loc: ["body", "nombres"], msg: "Este campo es obligatorio", type: "custom" });
});

test("permisos de edición por rol", async () => {
  const tutor = await e.login("tutor1@edutrack.pe");
  const director = await e.login("director@edutrack.pe");
  const propio = (await e.api.get("/api/estudiantes", tutor)).body[0];
  const base = { nombres: "Corregido", apellidos: propio.apellidos, aula_id: propio.aula_id, apoderado_id: propio.apoderado_id };
  expect((await e.api.put(`/api/estudiantes/${propio.id}`, tutor, base)).status).toBe(200);
  const otraAula = (await aulas(director)).find((a) => a.id !== propio.aula_id);
  const cambioAula = await e.api.put(`/api/estudiantes/${propio.id}`, tutor, { ...base, aula_id: otraAula.id });
  expect(cambioAula.status).toBe(403);
  expect(cambioAula.body.detail).toBe("El tutor solo puede corregir nombres y apellidos");
  const ajeno = (await e.api.get("/api/estudiantes", director)).body.find((x) => x.aula_id !== propio.aula_id);
  expect((await e.api.put(`/api/estudiantes/${ajeno.id}`, tutor, base)).status).toBe(403);
  expect((await e.api.put(`/api/estudiantes/${propio.id}`, await e.login("docente1@edutrack.pe"), base)).status).toBe(403);
  expect([403, 422]).toContain((await e.api.post("/api/estudiantes", tutor, {})).status);
  expect((await e.api.put("/api/estudiantes/99999", director, base)).status).toBe(404);
  expect((await e.api.put("/api/estudiantes/abc", director, base)).status).toBe(422);
});

test("RF-02: el tutor no modifica alumnos fuera de su tutoría", async () => {
  const director = await e.login("director@edutrack.pe");
  const ultima = (await aulas(director)).at(-1);
  const ajeno = (await e.api.get(`/api/estudiantes?aula_id=${ultima.id}`, director)).body[0];
  const tutor = await e.login("tutor1@edutrack.pe");
  const r = await e.api.put(`/api/estudiantes/${ajeno.id}`, tutor,
    { nombres: "X Y", apellidos: "Z W", aula_id: ajeno.aula_id, apoderado_id: ajeno.apoderado_id });
  expect(r.status).toBe(403);
  expect(r.body.detail).toBe("No tiene permisos para modificar alumnos fuera de su tutoría");
  const c = await e.api.put("/api/conducta", tutor, { estudiante_id: ajeno.id, bimestre: 1, valor: 1 });
  expect(c.status).toBe(403);
  expect(detalle(c)).toBe("No tiene permisos para modificar alumnos fuera de su tutoría");
});

test("listas y filtros de estudiantes, aulas y cursos por rol", async () => {
  const director = await e.login("director@edutrack.pe");
  expect((await e.api.get("/api/estudiantes", director)).body).toHaveLength(18);
  expect((await e.api.get("/api/estudiantes?grado=4", director)).body).toHaveLength(6);
  expect((await e.api.get("/api/estudiantes?grado=3&seccion=b", director)).body).toHaveLength(6);
  expect((await e.api.get("/api/estudiantes?grado=9", director)).status).toBe(422);
  expect((await e.api.get("/api/estudiantes?riesgo=morado", director)).status).toBe(422);
  expect((await e.api.get("/api/estudiantes?sin_calcular=talvez", director)).status).toBe(422);
  expect((await e.api.get("/api/aulas", await e.login("tutor1@edutrack.pe"))).body.map((a) => a.nombre)).toEqual(["3° A"]);

  const cursosDocente = (await e.api.get("/api/cursos", await e.login("docente1@edutrack.pe"))).body;
  expect(new Set(cursosDocente.map((c) => c.nombre))).toEqual(new Set(["Matemática", "Ciencia y Tecnología"]));
  expect((await e.api.get("/api/cursos", director)).body).toHaveLength(12);
  expect((await e.api.get("/api/cursos?aula_id=1", director)).body).toHaveLength(4);
  expect((await e.api.get("/api/cursos", await e.login("tutor1@edutrack.pe"))).body).toHaveLength(4);
  expect((await e.api.get("/api/apoderados", await e.login("tutor1@edutrack.pe"))).status).toBe(403);
});

test("HU07: portal familiar aislado", async () => {
  const padre = await e.login("padre@edutrack.pe");
  const padre2 = await e.login("padre2@edutrack.pe");
  const hijos = (await e.api.get("/api/estudiantes", padre)).body;
  const hijos2 = (await e.api.get("/api/estudiantes", padre2)).body;
  expect(hijos).toHaveLength(1);
  expect(hijos2).toHaveLength(1);
  expect(hijos[0].id).not.toBe(hijos2[0].id);

  await e.api.post(`/api/predicciones/estudiante/${hijos[0].id}`, await e.login("analista@edutrack.pe"));
  const ficha = (await e.api.get(`/api/estudiantes/${hijos[0].id}`, padre)).body;
  expect(ficha.notas.length).toBeGreaterThan(0);
  expect(ficha.asistencia_pct).not.toBeNull();
  expect(ficha.prediccion).not.toBeNull();
  expect(ficha.pautas.length).toBeGreaterThan(0);

  for (const ruta of [`/api/estudiantes/${hijos2[0].id}`, `/api/notas?estudiante_id=${hijos2[0].id}`,
    `/api/asistencias?estudiante_id=${hijos2[0].id}`, `/api/predicciones/estudiante/${hijos2[0].id}`]) {
    expect((await e.api.get(ruta, padre)).status).toBe(403);
  }
  expect((await e.api.get("/api/aulas", padre)).body[0].id).toBe(hijos[0].aula_id);
  expect((await e.api.get("/api/estudiantes/99999", padre)).status).toBe(404);
});

test("la ficha calcula asistencia, conducta y tareas vencidas", async () => {
  const padre = await e.login("padre@edutrack.pe");
  const hijo = (await e.api.get("/api/estudiantes", padre)).body[0];
  const ficha = (await e.api.get(`/api/estudiantes/${hijo.id}`, padre)).body;
  const asistencias = (await e.api.get(`/api/asistencias?estudiante_id=${hijo.id}`, padre)).body;
  const presentes = asistencias.filter((a) => a.presente).length;
  expect(ficha.asistencias_total).toBe(asistencias.length);
  expect(ficha.inasistencias).toBe(asistencias.length - presentes);
  expect(ficha.asistencia_pct).toBe(Number(((100 * presentes) / asistencias.length).toFixed(1)));
  expect(ficha.conducta).toHaveLength(1);
  expect(ficha.aula).toBe("3° A");

  // RF-11: las tareas futuras no cuentan como no entregadas.
  const tareas = (await e.api.get(`/api/tareas?estudiante_id=${hijo.id}`, padre)).body;
  const vencidas = tareas.filter((t) => t.dias_restantes <= 0);
  const esperado = Number((vencidas.filter((t) => t.entregada).length / vencidas.length).toFixed(3));
  expect(ficha.tareas_entregadas_pct).toBe(esperado);
});
