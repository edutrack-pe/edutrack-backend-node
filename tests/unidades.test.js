"use strict";
/** Pruebas unitarias: fechas, validación, DDL de MySQL, cliente ML y configuración. */
const fechas = require("../src/fechas");
const { sentencias, TABLAS } = require("../src/db/esquema");
const { crearClienteMl } = require("../src/servicios/ml");
const { generarPautas } = require("../src/servicios/pautas");
const { entero, booleano, fecha, validar, z } = require("../src/validacion");
const { HttpError } = require("../src/errores");

describe("fechas", () => {
  test("aritmética de días y formatos", () => {
    expect(fechas.sumarDias("2026-02-27", 2)).toBe("2026-03-01");
    expect(fechas.sumarDias("2026-01-01", -1)).toBe("2025-12-31");
    expect(fechas.diasEntre("2026-03-01", "2026-03-09")).toBe(8);
    expect(fechas.diaSemana("2026-11-30")).toBe(0); // lunes
    expect(fechas.formatoCorto("2026-03-09")).toBe("09/03/2026");
    expect(fechas.hoy()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fechas.ahoraDb()).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/);
  });
  test("validez de fechas y conversión a ISO", () => {
    expect(fechas.esFechaValida("2028-02-29")).toBe(true);
    expect(fechas.esFechaValida("2026-02-30")).toBe(false);
    expect(fechas.esFechaValida("30/01/2026")).toBe(false);
    expect(fechas.aIso("2026-05-01 10:00:00.000")).toBe("2026-05-01T10:00:00.000Z");
    expect(fechas.aIso("2026-05-01T10:00:00+00:00")).toBe("2026-05-01T10:00:00+00:00");
    expect(fechas.aIso(null)).toBeNull();
  });
});

describe("validación", () => {
  const Esquema = z.object({ n: entero({ min: 1, max: 4 }), b: booleano(), f: fecha() });
  test("convierte como el modo flexible de Pydantic", () => {
    expect(validar(Esquema, { n: "3", b: " TRUE ", f: "2026-01-05" }))
      .toEqual({ n: 3, b: true, f: "2026-01-05" });
    expect(validar(Esquema, { n: 2, b: 0, f: "2026-01-05" }).b).toBe(false);
  });
  test("errores con la forma de FastAPI", () => {
    let error;
    try {
      validar(Esquema, { n: 9, b: "x", f: "2026-02-30" }, "query");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(422);
    expect(error.detail.map((d) => d.loc)).toEqual([["query", "n"], ["query", "b"], ["query", "f"]]);
  });
});

describe("esquema de base de datos", () => {
  test("DDL de MySQL con InnoDB, utf8mb4, claves foráneas e índices", () => {
    const ddl = sentencias("mysql");
    expect(ddl).toHaveLength(TABLAS.length);
    expect(ddl.every((s) => s.endsWith("ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"))).toBe(true);
    const estudiante = ddl.find((s) => s.includes("CREATE TABLE IF NOT EXISTS `estudiante`"));
    expect(estudiante).toContain("INT NOT NULL AUTO_INCREMENT PRIMARY KEY");
    expect(estudiante).toContain("FOREIGN KEY (`aula_id`) REFERENCES `aula`(`id`)");
    expect(estudiante).toContain("INDEX ix_estudiante_aula_id");
  });
  test("DDL de SQLite con índices separados", () => {
    const ddl = sentencias("sqlite");
    expect(ddl.some((s) => s.startsWith("CREATE INDEX IF NOT EXISTS ix_estudiante_aula_id"))).toBe(true);
    expect(ddl.join("\n")).not.toContain("AUTO_INCREMENT");
  });
});

describe("cliente de edutrack-ml", () => {
  const original = global.fetch;
  afterEach(() => { global.fetch = original; });

  test("envía el lote y devuelve la respuesta", async () => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => [{ student_id: 1, riesgo: "verde" }] }));
    const ml = crearClienteMl("http://ml:8001/");
    expect(await ml.predecirLote([{ student_id: 1 }])).toEqual([{ student_id: 1, riesgo: "verde" }]);
    const [url, opciones] = global.fetch.mock.calls[0];
    expect(url).toBe("http://ml:8001/predict/batch");
    expect(JSON.parse(opciones.body)).toEqual([{ student_id: 1 }]);
    expect(await ml.predecirLote([])).toEqual([]);
  });
  test.each([
    [async () => { throw new Error("ECONNREFUSED"); }, "ECONNREFUSED"],
    [async () => ({ ok: false, status: 500 }), "HTTP 500"],
    [async () => ({ ok: true, json: async () => { throw new Error("x"); } }), "respuesta no válida"],
  ])("fallos del servicio se traducen a 502 (%#)", async (falso, texto) => {
    global.fetch = jest.fn(falso);
    await expect(crearClienteMl("http://ml").infoModelo()).rejects.toMatchObject({
      status: 502, detail: expect.stringContaining(texto),
    });
  });
});

describe("pool de bcrypt (DN-01)", () => {
  const pool = require("../src/servicios/bcrypt-pool");
  const bcryptjs = require("bcryptjs");

  test("hashes compatibles con bcrypt y verificaciones en paralelo", async () => {
    const hash = await pool.hash("clave-segura-1", 4);
    expect(bcryptjs.compareSync("clave-segura-1", hash)).toBe(true);
    const resultados = await Promise.all(
      Array.from({ length: pool.TAMANO * 3 }, (_, i) => pool.compare(i % 2 ? "clave-segura-1" : "otra", hash)));
    expect(resultados).toEqual(resultados.map((_, i) => i % 2 === 1));
  });
  test("un error dentro del hilo rechaza la promesa", async () => {
    await expect(pool.compare(123, "no-es-un-hash")).rejects.toThrow();
  });
});

describe("pautas", () => {
  test("una pauta por factor y una genérica si no hay factores", () => {
    const pautas = generarPautas(["promedio", "inasistencias"], "rojo");
    expect(pautas.length).toBeGreaterThanOrEqual(2);
    expect(new Set(pautas.map(([f]) => f))).toEqual(new Set(["promedio", "inasistencias"]));
    expect(generarPautas([], "verde").length).toBeGreaterThan(0);
  });
});

describe("configuración", () => {
  const anterior = { ...process.env };
  afterEach(() => { process.env = { ...anterior }; jest.resetModules(); });

  test("en producción exige un JWT_SECRET propio", () => {
    process.env = { ...anterior, NODE_ENV: "production", JWT_SECRET: "" };
    const { obtenerConfig } = require("../src/config");
    expect(() => obtenerConfig()).toThrow();
  });
  test("lee las variables de entorno", () => {
    process.env = {
      ...anterior, NODE_ENV: "test", JWT_SECRET: "x".repeat(40), CORS_ORIGINS: "http://a.pe, http://b.pe", PORT: "9000",
    };
    const { obtenerConfig } = require("../src/config");
    const cfg = obtenerConfig();
    expect(cfg.corsOrigins).toEqual(["http://a.pe", "http://b.pe"]);
    expect(cfg.port).toBe(9000);
    expect(cfg.jwtExpiresMinutes).toBe(480);
  });
});
