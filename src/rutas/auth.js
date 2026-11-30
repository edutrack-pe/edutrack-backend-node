"use strict";
/** RF-01 · Inicio de sesión (JWT) y usuario actual. */
const express = require("express");
const { HttpError } = require("../errores");
const { autenticar, crearToken, verificarPassword } = require("../seguridad");
const { validar, z } = require("../validacion");
const { h, dbDe } = require("./comun");

const router = express.Router();

// Formulario OAuth2 (application/x-www-form-urlencoded): username = email del usuario.
const LoginForm = z.object({ username: z.string(), password: z.string() });

router.post("/auth/login", h(async (req, res) => {
  const form = validar(LoginForm, req.body);
  const user = await dbDe(req).get("SELECT * FROM `user` WHERE email = ?", [form.username.trim().toLowerCase()]);
  if (!user || !user.activo || !(await verificarPassword(form.password, user.hashed_password))) {
    throw new HttpError(401, "Credenciales incorrectas");
  }
  res.json({
    access_token: crearToken(user, req.app.locals.cfg), token_type: "bearer", rol: user.rol, nombre: user.nombre,
  });
}));

router.get("/auth/me", autenticar, (req, res) => {
  res.json(req.user);
});

module.exports = router;
