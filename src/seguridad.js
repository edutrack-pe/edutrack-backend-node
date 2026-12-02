"use strict";
/** Autenticación JWT (HS256), contraseñas con bcrypt y RBAC por rol. */
const jwt = require("jsonwebtoken");
const bcrypt = require("./servicios/bcrypt-pool"); // bcrypt fuera del hilo principal (DN-01)
const { HttpError } = require("./errores");

const ROLES = ["director", "docente", "tutor", "padre", "analista"];
const RONDAS_BCRYPT = 12;

function hashPassword(password) {
  return bcrypt.hash(password, RONDAS_BCRYPT);
}

function verificarPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function crearToken(usuario, cfg) {
  const exp = Math.floor(Date.now() / 1000) + cfg.jwtExpiresMinutes * 60;
  return jwt.sign({ sub: String(usuario.id), rol: usuario.rol, exp }, cfg.jwtSecret, { algorithm: "HS256" });
}

const noAutenticado = () => new HttpError(401, "Not authenticated", { "WWW-Authenticate": "Bearer" });
const tokenInvalido = () => new HttpError(401, "Token inválido o expirado", { "WWW-Authenticate": "Bearer" });

/** Middleware: exige `Authorization: Bearer <token>` válido y deja el usuario en `req.user`. */
function autenticar(req, _res, next) {
  const cabecera = req.get("authorization") || "";
  const [esquema, token] = cabecera.split(" ");
  if (!token || esquema.toLowerCase() !== "bearer") return next(noAutenticado());
  let payload;
  try {
    payload = jwt.verify(token, req.app.locals.cfg.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    return next(tokenInvalido());
  }
  const id = Number(payload.sub);
  if (!Number.isInteger(id)) return next(tokenInvalido());
  req.app.locals.db.get("SELECT id, email, nombre, rol, activo FROM `user` WHERE id = ?", [id])
    .then((u) => {
      if (!u || !u.activo) return next(tokenInvalido());
      req.user = { id: u.id, email: u.email, nombre: u.nombre, rol: u.rol };
      return next();
    })
    .catch(next);
}

/** RBAC: autentica y solo deja pasar a los roles indicados. */
function requiereRol(...roles) {
  return [autenticar, (req, _res, next) => {
    if (!roles.includes(req.user.rol)) return next(new HttpError(403, "No tienes permiso para esta acción"));
    return next();
  }];
}

module.exports = { ROLES, hashPassword, verificarPassword, crearToken, autenticar, requiereRol };
