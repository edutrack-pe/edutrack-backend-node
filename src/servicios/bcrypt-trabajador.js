"use strict";
/** Hilo de trabajo del pool de bcrypt (ver bcrypt-pool.js). */
const { parentPort } = require("node:worker_threads");
const bcrypt = require("bcryptjs");

parentPort.on("message", ({ id, op, args }) => {
  try {
    const valor = op === "hash" ? bcrypt.hashSync(args[0], args[1]) : bcrypt.compareSync(args[0], args[1]);
    parentPort.postMessage({ id, ok: true, valor });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: e.message });
  }
});
