"use strict";
/** Esquemas de entrada de la API (mismo contrato que el backend original). */
const { z, entero, decimal, aNumero, booleano, fecha, opcional } = require("./validacion");

const RIESGOS = ["verde", "amarillo", "rojo"];
const ESTADOS_ACTA = ["En Seguimiento", "Cumplido"];

const MSG_ACUERDOS = "Complete la descripción de los acuerdos antes de guardar";
const MSG_UMBRAL = "El umbral debe ser un valor decimal entre 0.0 y 1.0";
const MSG_PROMEDIO = "El campo Promedio Bimestral es obligatorio";

/** Texto obligatorio con espacios normalizados («  Ana   María » → «Ana María»). */
const textoLimpio = (min, max) => z.string().min(min).max(max).transform((v, ctx) => {
  const limpio = v.split(/\s+/).filter(Boolean).join(" ");
  if (!limpio) {
    ctx.addIssue({ code: "custom", message: "Este campo es obligatorio" });
    return z.NEVER;
  }
  return limpio;
});

const EstudianteBase = {
  nombres: textoLimpio(2, 100),
  apellidos: textoLimpio(2, 100),
  aula_id: entero(),
  apoderado_id: opcional(entero()),
};

const EstudianteIn = z.object({
  ...EstudianteBase,
  codigo: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
    z.string().regex(/^[A-Z]\d{4,8}$/, "El código debe ser una letra seguida de 4 a 8 dígitos (p. ej. A0123)"),
  ),
});

const EstudianteUpdate = z.object(EstudianteBase);

const NotaIn = z.object({
  estudiante_id: entero(),
  curso_id: entero(),
  bimestre: entero({ min: 1, max: 4 }),
  valor: decimal({ min: 0, max: 20 }),
});

/** Vacío, null o ausente → un único error con el mensaje de RF-02 (no «Tipo de dato inválido»). */
const vacio = (v) => v === undefined || v === null || (typeof v === "string" && !v.trim());
const NotaUpdate = z.object({
  valor: z.any()
    .refine((v) => !vacio(v), { message: MSG_PROMEDIO })
    .pipe(z.preprocess(aNumero, z.number().finite().gte(0).lte(20))),
});

const ConductaIn = z.object({
  estudiante_id: entero(),
  bimestre: entero({ min: 1, max: 4 }),
  valor: entero({ min: 1, max: 3 }), // 1 buena, 2 regular, 3 necesita mejorar
  observacion: opcional(z.string().max(255)),
});

const AsistenciaIn = z.object({
  estudiante_id: entero(),
  fecha: fecha(),
  presente: z.preprocess((v) => (v === undefined ? true : v), booleano()),
});

const EncuestaIn = z.object({
  estudiante_id: entero(),
  horas_estudio: decimal({ min: 0, max: 60 }),
  nivel_edu_padres: entero({ min: 1, max: 3 }),
  acceso_tecnologia: booleano(),
  tiempo_disponible_padres: entero({ min: 1, max: 3 }),
  comunicacion_familiar: entero({ min: 1, max: 3 }),
});

const ActaIn = z.object({
  estudiante_id: entero(),
  fecha: fecha(),
  acuerdos: z.any()
    .transform((v) => (typeof v === "string" ? v.split(/\s+/).filter(Boolean).join(" ") : ""))
    .refine((v) => v.length >= 3, { message: MSG_ACUERDOS })
    .pipe(z.string().max(1000)),
  compromisos: opcional(z.string().max(1000)),
  estado: z.preprocess((v) => (v === undefined ? "En Seguimiento" : v), z.enum(ESTADOS_ACTA)),
});

const ActaEstadoIn = z.object({ estado: z.enum(ESTADOS_ACTA) });

const TareaEntregaIn = z.object({ entregada: booleano() });

const EventoIn = z.object({
  aula_id: entero(),
  curso_id: opcional(entero()),
  titulo: z.string().max(150),
  fecha: fecha(),
});

const umbral = () => z.any()
  .transform((v) => (typeof v === "boolean" ? NaN : aNumero(v)))
  .superRefine((n, ctx) => {
    if (typeof n !== "number" || Number.isNaN(n) || n < 0 || n > 1) {
      // fatal: si un umbral es inválido no se evalúa la regla amarillo < rojo (como el validador de Pydantic).
      ctx.addIssue({ code: "custom", message: MSG_UMBRAL, fatal: true });
    }
  });

const ConfigRiesgoIO = z.object({ umbral_amarillo: umbral(), umbral_rojo: umbral() })
  .refine((c) => c.umbral_amarillo < c.umbral_rojo, { message: "umbral_amarillo debe ser menor que umbral_rojo" });

// ---------- Parámetros de consulta ----------

const consultaOpcional = (esquema) => z.preprocess((v) => (v === undefined || v === "" ? undefined : v), esquema.optional());
const bandera = () => z.preprocess((v) => (v === undefined ? false : v), booleano());

const ConsultaEstudiantes = z.object({
  aula_id: consultaOpcional(entero()),
  grado: consultaOpcional(entero({ min: 1, max: 5 })),
  seccion: consultaOpcional(z.string().max(5)),
  riesgo: consultaOpcional(z.enum(RIESGOS)),
  sin_calcular: bandera(),
});

const ConsultaDashboard = z.object({
  grado: consultaOpcional(entero({ min: 1, max: 5 })),
  seccion: consultaOpcional(z.string().max(5)),
});

const ConsultaBimestre = z.object({
  bimestre: z.preprocess((v) => (v === undefined ? 1 : v), entero({ min: 1, max: 4 })),
});

const ConsultaEstudianteId = z.object({ estudiante_id: entero() });
const ConsultaAula = z.object({ aula_id: consultaOpcional(entero()) });
const ConsultaTipo = z.object({
  tipo: z.preprocess((v) => (v === undefined ? "notas" : v), z.enum(["notas", "asistencias"])),
});

module.exports = {
  RIESGOS, MSG_ACUERDOS, MSG_UMBRAL, MSG_PROMEDIO,
  EstudianteIn, EstudianteUpdate, NotaIn, NotaUpdate, ConductaIn, AsistenciaIn, EncuestaIn, ActaIn, ActaEstadoIn,
  TareaEntregaIn, EventoIn, ConfigRiesgoIO,
  ConsultaEstudiantes, ConsultaDashboard, ConsultaBimestre, ConsultaEstudianteId, ConsultaAula, ConsultaTipo,
  z, bandera,
};
