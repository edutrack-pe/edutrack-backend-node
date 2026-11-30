"use strict";
/** HU01 · Autenticación JWT, expiración de 8 horas y RBAC. */
const jwt = require("jsonwebtoken");
const { CFG, PASSWORD, crearEntorno } = require("./ayuda");

let e;
beforeEach(async () => { e = await crearEntorno(); });
afterEach(() => e.cerrar());

test("el token dura 8 horas y lleva el rol", async () => {
  const r = await e.api.post("/api/auth/login", {}, "username=tutor1@edutrack.pe&password=" + PASSWORD)
    .type("form");
  expect(r.status).toBe(200);
  expect(r.body.token_type).toBe("bearer");
  const datos = jwt.verify(r.body.access_token, CFG.jwtSecret);
  const horas = (datos.exp - Date.now() / 1000) / 3600;
  expect(horas).toBeGreaterThan(7.9);
  expect(horas).toBeLessThanOrEqual(8);
  expect(datos.rol).toBe("tutor");
});

test("el correo se normaliza (mayúsculas y espacios)", async () => {
  const r = await e.api.post("/api/auth/login", {}).type("form")
    .send({ username: "  Director@EduTrack.pe ", password: PASSWORD });
  expect(r.status).toBe(200);
  expect(r.body.rol).toBe("director");
});

test("credenciales incorrectas no generan token", async () => {
  const r = await e.api.post("/api/auth/login", {}).type("form").send({ username: "tutor1@edutrack.pe", password: "otra" });
  expect(r.status).toBe(401);
  expect(r.body).toEqual({ detail: "Credenciales incorrectas" });
  const noExiste = await e.api.post("/api/auth/login", {}).type("form").send({ username: "nadie@edutrack.pe", password: "x" });
  expect(noExiste.status).toBe(401);
});

test("login sin campos devuelve 422", async () => {
  const r = await e.api.post("/api/auth/login", {}).type("form").send({});
  expect(r.status).toBe(422);
  expect(r.body.detail.map((d) => d.loc.join("."))).toEqual(["body.username", "body.password"]);
});

test.each(["/api/estudiantes", "/api/dashboard/resumen", "/api/alertas", "/api/aulas", "/api/auth/me"])(
  "sin token: 401 en %s", async (ruta) => {
    const r = await e.api.get(ruta);
    expect(r.status).toBe(401);
    expect(r.headers["www-authenticate"]).toBe("Bearer");
  });

test("token vencido, alterado o de usuario inexistente: 401", async () => {
  const vencido = jwt.sign({ sub: "1", rol: "director", exp: 1 }, CFG.jwtSecret);
  const alterado = jwt.sign({ sub: "1", rol: "director", exp: 4_000_000_000 }, "otro-secreto");
  const inexistente = jwt.sign({ sub: "9999", rol: "director", exp: 4_000_000_000 }, CFG.jwtSecret);
  const sinSub = jwt.sign({ sub: "abc", rol: "director", exp: 4_000_000_000 }, CFG.jwtSecret);
  for (const token of [vencido, alterado, inexistente, sinSub, "no-es-un-jwt"]) {
    const r = await e.api.get("/api/estudiantes", { Authorization: `Bearer ${token}` });
    expect(r.status).toBe(401);
    expect(r.body.detail).toBe("Token inválido o expirado");
  }
});

test("un usuario desactivado ya no puede entrar", async () => {
  const h = await e.login("tutor1@edutrack.pe");
  await e.db.run("UPDATE `user` SET activo = 0 WHERE email = ?", ["tutor1@edutrack.pe"]);
  expect((await e.api.get("/api/aulas", h)).status).toBe(401);
  const r = await e.api.post("/api/auth/login", {}).type("form").send({ username: "tutor1@edutrack.pe", password: PASSWORD });
  expect(r.status).toBe(401);
});

test("rol sin permiso: 403", async () => {
  const docente = await e.login("docente1@edutrack.pe");
  expect((await e.api.put("/api/config/riesgo", docente, { umbral_amarillo: 0.4, umbral_rojo: 0.7 })).status).toBe(403);
  expect((await e.api.get("/api/alertas", docente)).status).toBe(403);
  const r = await e.api.get("/api/dashboard/resumen", await e.login("padre@edutrack.pe"));
  expect(r.status).toBe(403);
  expect(r.body.detail).toBe("No tienes permiso para esta acción");
});

test("/auth/me devuelve el usuario actual sin la contraseña", async () => {
  const r = await e.api.get("/api/auth/me", await e.login("analista@edutrack.pe"));
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ id: expect.any(Number), email: "analista@edutrack.pe", nombre: "Analista Funcional", rol: "analista" });
});

test("salud, cabeceras de seguridad, CORS y rutas inexistentes", async () => {
  const salud = await e.api.get("/health");
  expect(salud.body).toEqual({ status: "ok" });
  expect(salud.headers["x-content-type-options"]).toBe("nosniff");
  expect(salud.headers["x-powered-by"]).toBeUndefined();
  const cors = await e.api.get("/health").set("Origin", "http://localhost:5173");
  expect(cors.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  const ajeno = await e.api.get("/health").set("Origin", "https://otro.example");
  expect(ajeno.headers["access-control-allow-origin"]).toBeUndefined();
  const nada = await e.api.get("/api/no-existe");
  expect(nada.status).toBe(404);
  expect(nada.body).toEqual({ detail: "Not Found" });
});
