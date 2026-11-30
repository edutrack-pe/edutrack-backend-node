"use strict";
/**
 * Acceso a datos con una API mínima común para MySQL (producción) y SQLite (desarrollo y pruebas):
 *   all(sql, params) → filas · get(sql, params) → fila | undefined · run(sql, params) → { insertId, changes }
 *   transaction(async (tx) => …) → mismo API dentro de una transacción.
 * SQLite usa el módulo integrado `node:sqlite` (sin compilación nativa); MySQL usa `mysql2`.
 */
const fs = require("node:fs");

function normalizar(valor) {
  if (valor === undefined) return null;
  if (typeof valor === "boolean") return valor ? 1 : 0;
  return valor;
}

class SqliteDb {
  constructor(archivo) {
    const { DatabaseSync } = require("node:sqlite");
    this.dialecto = "sqlite";
    this.db = new DatabaseSync(archivo);
    this.db.exec("PRAGMA foreign_keys = ON");
    this.cola = Promise.resolve();
    this.tx = {
      dialecto: "sqlite",
      all: async (sql, p = []) => this.ejecutar(sql, p, "all"),
      get: async (sql, p = []) => this.ejecutar(sql, p, "get"),
      run: async (sql, p = []) => this.ejecutar(sql, p, "run"),
    };
  }

  ejecutar(sql, params, modo) {
    const sentencia = this.db.prepare(sql);
    const valores = params.map(normalizar);
    if (modo === "all") return sentencia.all(...valores).map((f) => ({ ...f }));
    if (modo === "get") {
      const fila = sentencia.get(...valores);
      return fila ? { ...fila } : undefined;
    }
    const r = sentencia.run(...valores);
    return { insertId: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  /** Serializa el acceso: una transacción en curso no se mezcla con consultas de otras peticiones. */
  async conCandado(fn) {
    const anterior = this.cola;
    let liberar;
    this.cola = new Promise((r) => { liberar = r; });
    await anterior;
    try {
      return await fn();
    } finally {
      liberar();
    }
  }

  all(sql, p = []) { return this.conCandado(() => this.ejecutar(sql, p, "all")); }
  get(sql, p = []) { return this.conCandado(() => this.ejecutar(sql, p, "get")); }
  run(sql, p = []) { return this.conCandado(() => this.ejecutar(sql, p, "run")); }
  exec(sql) { return this.conCandado(() => this.db.exec(sql)); }

  transaction(fn) {
    return this.conCandado(async () => {
      this.db.exec("BEGIN");
      try {
        const r = await fn(this.tx);
        this.db.exec("COMMIT");
        return r;
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    });
  }

  async close() { this.db.close(); }
}

class MysqlDb {
  constructor(url, sslCa) {
    const mysql = require("mysql2/promise");
    this.dialecto = "mysql";
    const u = new URL(url.replace(/^mysql\+\w+:/, "mysql:"));
    const ssl = MysqlDb.opcionesTls(u, sslCa);
    this.pool = mysql.createPool({
      host: u.hostname,
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, "")),
      ssl,
      connectionLimit: 10,
      dateStrings: true, // DATE → "AAAA-MM-DD" y DATETIME → "AAAA-MM-DD hh:mm:ss.mmm", igual que en SQLite
      decimalNumbers: true,
      timezone: "Z",
      charset: "utf8mb4",
    });
  }

  /** TLS: ?ssl_ca=/ruta/ca.pem o DATABASE_SSL_CA; ?ssl_check_hostname=false; ?ssl=true usa las CA del sistema. */
  static opcionesTls(u, sslCa) {
    const ca = u.searchParams.get("ssl_ca") || sslCa;
    const verificarHost = u.searchParams.get("ssl_check_hostname") !== "false";
    const activar = ca || u.searchParams.get("ssl") === "true" || u.searchParams.has("ssl_check_hostname");
    if (!activar) return undefined;
    const ssl = { rejectUnauthorized: true };
    if (ca) ssl.ca = fs.readFileSync(ca, "utf8");
    if (!verificarHost) ssl.checkServerIdentity = () => undefined;
    return ssl;
  }

  static envolver(origen) {
    return {
      dialecto: "mysql",
      all: async (sql, p = []) => (await origen.query(sql, p.map(normalizar)))[0],
      get: async (sql, p = []) => (await origen.query(sql, p.map(normalizar)))[0][0],
      run: async (sql, p = []) => {
        const [r] = await origen.query(sql, p.map(normalizar));
        return { insertId: r.insertId, changes: r.affectedRows };
      },
    };
  }

  all(sql, p) { return MysqlDb.envolver(this.pool).all(sql, p); }
  get(sql, p) { return MysqlDb.envolver(this.pool).get(sql, p); }
  run(sql, p) { return MysqlDb.envolver(this.pool).run(sql, p); }
  exec(sql) { return this.pool.query(sql); }

  async transaction(fn) {
    const conexion = await this.pool.getConnection();
    try {
      await conexion.beginTransaction();
      const r = await fn(MysqlDb.envolver(conexion));
      await conexion.commit();
      return r;
    } catch (e) {
      await conexion.rollback();
      throw e;
    } finally {
      conexion.release();
    }
  }

  close() { return this.pool.end(); }
}

/** sqlite:./archivo.db · sqlite::memory: · sqlite:///ruta (formato del backend Python) · mysql://… */
function crearDb(url, sslCa = "") {
  if (url.startsWith("mysql")) return new MysqlDb(url, sslCa);
  if (url.startsWith("sqlite")) {
    const ruta = url.replace(/^sqlite:(\/\/\/?)?/, "") || ":memory:";
    return new SqliteDb(ruta);
  }
  throw new Error(`DATABASE_URL no soportada: use sqlite:… o mysql://…`);
}

/** "(?, ?, ?)" para cláusulas IN; con una lista vacía devuelve "(NULL)" (no coincide con nada). */
function enLista(valores) {
  return valores.length ? `(${valores.map(() => "?").join(", ")})` : "(NULL)";
}

module.exports = { crearDb, enLista };
