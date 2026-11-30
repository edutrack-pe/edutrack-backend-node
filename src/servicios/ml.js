"use strict";
/** Cliente HTTP del microservicio edutrack-ml (Python / FastAPI). */
const { HttpError } = require("../errores");

async function pedir(url, opciones, espera) {
  let r;
  try {
    r = await fetch(url, { ...opciones, signal: AbortSignal.timeout(espera) });
  } catch (e) {
    throw new HttpError(502, `El servicio de ML no respondió correctamente: ${e.name === "TimeoutError" ? "tiempo de espera agotado" : e.message}`);
  }
  if (!r.ok) throw new HttpError(502, `El servicio de ML no respondió correctamente: HTTP ${r.status}`);
  try {
    return await r.json();
  } catch {
    throw new HttpError(502, "El servicio de ML no respondió correctamente: respuesta no válida");
  }
}

/** Cliente real; las pruebas lo reemplazan por uno falso. */
function crearClienteMl(baseUrl) {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    /** POST /predict/batch → [{ student_id, riesgo, probabilidad, factores, modelo_version }] */
    async predecirLote(solicitudes) {
      if (!solicitudes.length) return [];
      return pedir(`${base}/predict/batch`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(solicitudes),
      }, 30_000);
    },
    /** GET /modelo → versión, variables, umbral y evaluación del modelo publicado. */
    infoModelo() {
      return pedir(`${base}/modelo`, { method: "GET" }, 10_000);
    },
  };
}

// Claves con las que ml-service reporta la sensibilidad al umbral de decisión.
const SENSIBILIDAD = ["con_umbral_sistema_0_4", "con_umbral_0_5", "con_umbral_alto_0_7"];

/** Traduce la ficha del modelo que entrega edutrack-ml al contrato de la API (sin recalcular nada). */
function aModeloOut(info) {
  const ev = info.evaluacion;
  let evaluacion = null;
  if (ev) {
    const prueba = ev.prueba;
    const vif = ev.vif || {};
    const valoresVif = Object.values(vif);
    evaluacion = {
      datos: ev.datos,
      validacion_cruzada: ev.validacion_cruzada,
      prueba: Object.fromEntries(["umbral", "precision", "recall", "f1", "matriz_confusion", "auc_roc"].map((k) => [k, prueba[k]])),
      sensibilidad_umbral: SENSIBILIDAD.filter((k) => k in prueba).map((k) => prueba[k]).sort((a, b) => a.umbral - b.umbral),
      importancia_variables: Object.entries(ev.importancia_variables || {})
        .sort((a, b) => b[1] - a[1]).map(([variable, importancia]) => ({ variable, importancia })),
      variables_descartadas_vif: ev.variables_descartadas_vif || [],
      vif_maximo: valoresVif.length ? Math.max(...valoresVif) : null,
      mejores_hiperparametros: ev.mejores_hiperparametros || {},
      metas: ev.metas,
      cumple_rnf02: ev.cumple_rnf02,
    };
  }
  return {
    version: info.version,
    fecha_entrenamiento: info.fecha_entrenamiento ?? null,
    variables: info.variables_modelo || [],
    umbral_decision: info.umbral_decision ?? null,
    evaluacion,
  };
}

module.exports = { crearClienteMl, aModeloOut };
