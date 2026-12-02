"use strict";
/**
 * bcrypt en un pool de hilos de trabajo (worker_threads).
 *
 * bcryptjs es JavaScript puro: cada verificación de 12 rondas ocupa ~0,5 s de CPU. En el hilo principal, varios
 * logins simultáneos se atendían en serie y además frenaban al resto de rutas (prueba de carga: p95 del login 11 s,
 * defecto DN-01). Aquí el cálculo corre en paralelo en otros hilos y el hilo principal sigue atendiendo.
 */
const os = require("node:os");
const path = require("node:path");
const { Worker } = require("node:worker_threads");

const TAMANO = Math.max(1, Math.min(4, os.availableParallelism() - 1));
const SCRIPT = path.join(__dirname, "bcrypt-trabajador.js");

const libres = [];
const cola = [];
let creados = 0;
let secuencia = 0;
const pendientes = new Map();

function crearTrabajador() {
  const w = new Worker(SCRIPT);
  w.unref(); // no mantiene vivo el proceso (pruebas, apagado ordenado)
  w.on("message", ({ id, ok, valor, error }) => {
    const p = pendientes.get(id);
    pendientes.delete(id);
    liberar(w);
    if (p) (ok ? p.resolve(valor) : p.reject(new Error(error)));
  });
  w.on("error", (e) => {
    // Un hilo caído rechaza sus tareas y se reemplaza en la próxima solicitud.
    for (const [id, p] of pendientes) {
      if (p.trabajador === w) {
        pendientes.delete(id);
        p.reject(e);
      }
    }
    creados -= 1;
    const i = libres.indexOf(w);
    if (i >= 0) libres.splice(i, 1);
  });
  creados += 1;
  return w;
}

function despachar(w, tarea) {
  const id = ++secuencia;
  pendientes.set(id, { ...tarea, trabajador: w });
  w.ref();
  w.postMessage({ id, op: tarea.op, args: tarea.args });
}

function liberar(w) {
  w.unref();
  const siguiente = cola.shift();
  if (siguiente) despachar(w, siguiente);
  else libres.push(w);
}

function ejecutar(op, args) {
  return new Promise((resolve, reject) => {
    const tarea = { op, args, resolve, reject };
    const w = libres.pop() || (creados < TAMANO ? crearTrabajador() : null);
    if (w) despachar(w, tarea);
    else cola.push(tarea);
  });
}

module.exports = {
  hash: (texto, rondas) => ejecutar("hash", [texto, rondas]),
  compare: (texto, hash) => ejecutar("compare", [texto, hash]),
  TAMANO,
};
