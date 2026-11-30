"use strict";
/** Reporte PDF consolidado por aula (RF-09) con PDFKit. */
const PDFDocument = require("pdfkit");
const { formatoCorto, hoy } = require("../fechas");

const COLORES = { verde: "#2e7d32", amarillo: "#f9a825", rojo: "#c62828" };
const COLUMNAS = [
  ["Código", 60], ["Estudiante", 170], ["Promedio", 60], ["Faltas", 45], ["Riesgo", 90], ["Prob.", 50],
];

/** filas: [{ codigo, nombre, promedio, inasistencias, riesgo, probabilidad }] → Buffer con el PDF. */
function reporteAulaPdf(colegio, aula, filas) {
  return new Promise((resolve, reject) => {
    const fecha = hoy();
    const anio = fecha.slice(0, 4);
    const doc = new PDFDocument({
      size: "A4", margin: 50,
      info: { Title: `Reporte bimestral ${anio} · ${aula}`, Author: colegio || "EduTrack" },
    });
    const partes = [];
    doc.on("data", (p) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);

    const izquierda = doc.page.margins.left;
    const ancho = COLUMNAS.reduce((a, [, w]) => a + w, 0);

    // Membrete
    const yMembrete = doc.y;
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#000").text(colegio || "Institución educativa", izquierda, yMembrete, { width: 340 });
    doc.font("Helvetica").fontSize(9).text(`EduTrack\nAlerta temprana\n${formatoCorto(fecha)}`, izquierda + 340, yMembrete, { width: ancho - 340, align: "right" });
    const yLinea = Math.max(doc.y, yMembrete + 40) + 6;
    doc.moveTo(izquierda, yLinea).lineTo(izquierda + ancho, yLinea).lineWidth(1.2).strokeColor("#2f5d50").stroke();

    doc.font("Helvetica-Bold").fontSize(18).fillColor("#000")
      .text(`Reporte bimestral ${anio} · Aula ${aula}`, izquierda, yLinea + 16, { width: ancho, align: "center" });
    doc.font("Helvetica").fontSize(10).text("Consolidado de riesgo académico por estudiante", { width: ancho });
    const cuenta = (r) => filas.filter((f) => f.riesgo === r).length;
    doc.moveDown(0.6).text(`Riesgo alto: ${cuenta("rojo")} · moderado: ${cuenta("amarillo")} · bajo: ${cuenta("verde")}`);
    doc.moveDown(0.8);

    // Tabla
    const alto = 16;
    const fila = (valores, { cabecera = false, color = null } = {}) => {
      if (doc.y + alto > doc.page.height - doc.page.margins.bottom - 30) doc.addPage();
      const y = doc.y;
      let x = izquierda;
      if (cabecera) doc.rect(izquierda, y, ancho, alto).fill("#263238");
      COLUMNAS.forEach(([, w], i) => {
        doc.rect(x, y, w, alto).lineWidth(0.4).strokeColor("#808080").stroke();
        const esRiesgo = i === 4 && color;
        doc.font(cabecera || esRiesgo ? "Helvetica-Bold" : "Helvetica").fontSize(8)
          .fillColor(cabecera ? "#ffffff" : esRiesgo ? color : "#000000")
          .text(String(valores[i]), x + 3, y + 4, { width: w - 6, height: alto - 4, ellipsis: true, lineBreak: false });
        x += w;
      });
      doc.x = izquierda;
      doc.y = y + alto;
    };
    fila(COLUMNAS.map(([t]) => t), { cabecera: true });
    for (const f of filas) {
      fila([
        f.codigo, f.nombre, f.promedio != null ? f.promedio.toFixed(1) : "-", f.inasistencias,
        (f.riesgo || "sin calcular").toUpperCase(),
        f.probabilidad != null ? `${(f.probabilidad * 100).toFixed(0)}%` : "-",
      ], { color: COLORES[f.riesgo] || null });
    }

    doc.moveDown(1.4).font("Helvetica-Oblique").fontSize(9).fillColor("#000")
      .text("Documento confidencial. Contiene datos personales de menores de edad (Ley N° 29733).", izquierda, doc.y, { width: ancho });
    doc.end();
  });
}

module.exports = { reporteAulaPdf };
