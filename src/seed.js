"use strict";
/** Datos de demostración (sintéticos, sin datos reales de menores). Reproducibles con una semilla fija. */
const { ahoraDb, diaSemana, hoy, sumarDias } = require("./fechas");
const { hashPassword } = require("./seguridad");

const NOMBRES = ["Ana", "Luis", "María", "José", "Lucía", "Carlos", "Valeria", "Diego", "Camila", "Mateo",
  "Sofía", "Andrés", "Daniela", "Jorge", "Fernanda", "Renzo", "Alessandra", "Bruno", "Ximena", "Piero"];
const APELLIDOS = ["Quispe", "Flores", "Rojas", "Huamán", "Mendoza", "Torres", "Vargas", "Castillo", "Ramos",
  "Chávez", "Díaz", "Gutiérrez", "Paredes", "Salazar", "Cruz", "Vega", "Ríos", "Campos"];
const CURSOS = ["Matemática", "Comunicación", "Ciencia y Tecnología", "Inglés"];

// Comentario del tutor según la conducta del bimestre (RF-07). Textos neutros, sin lenguaje estigmatizante.
const OBSERVACIONES_TUTOR = {
  1: "Participa en clase y cumple los acuerdos del aula.",
  2: "Puede mejorar la puntualidad en la entrega de trabajos; conversaremos con la familia.",
  3: "Acordamos acompañamiento semanal para organizar sus responsabilidades.",
};

const USUARIOS = [
  ["director@edutrack.pe", "Dirección Académica", "director"],
  ["analista@edutrack.pe", "Analista Funcional", "analista"],
  ["tutor1@edutrack.pe", "Tutor 3° A", "tutor"],
  ["tutor2@edutrack.pe", "Tutor 3° B", "tutor"],
  ["tutor3@edutrack.pe", "Tutor 4° A", "tutor"],
  ["docente1@edutrack.pe", "Docente de Ciencias", "docente"],
  ["docente2@edutrack.pe", "Docente de Letras", "docente"],
  ["padre@edutrack.pe", "Apoderado Demo", "padre"],
  ["padre2@edutrack.pe", "Apoderada Demo 2", "padre"],
];

/** Generador pseudoaleatorio con semilla (mulberry32). */
function crearAzar(semilla) {
  let a = semilla >>> 0;
  const random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    random,
    uniform: (lo, hi) => lo + (hi - lo) * random(),
    randint: (lo, hi) => lo + Math.floor(random() * (hi - lo + 1)),
    choice: (lista) => lista[Math.floor(random() * lista.length)],
    gauss: (media, sigma) => {
      const u = 1 - random();
      const v = random();
      return media + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}

const r1 = (v) => Math.round(v * 10) / 10;

/** Inserta varias filas en lotes (pocas idas y vueltas a la base, importante con MySQL remoto). */
async function insertarVarios(tx, tabla, columnas, filas, lote = 400) {
  for (let i = 0; i < filas.length; i += lote) {
    const parte = filas.slice(i, i + lote);
    const marcas = parte.map(() => `(${columnas.map(() => "?").join(", ")})`).join(", ");
    await tx.run(`INSERT INTO ${tabla} (${columnas.join(", ")}) VALUES ${marcas}`, parte.flat());
  }
}

async function poblar(db, password, { alumnosPorAula = 30, semilla = 7 } = {}) {
  if (await db.get("SELECT id FROM `user` LIMIT 1")) return { mensaje: "La base de datos ya tiene datos; no se hizo nada." };
  const hashed = await hashPassword(password);

  return db.transaction(async (tx) => {
    const rng = crearAzar(semilla);
    const usuarios = {};
    for (const [email, nombre, rol] of USUARIOS) {
      usuarios[email] = (await tx.run("INSERT INTO `user` (email, nombre, hashed_password, rol, activo) VALUES (?, ?, ?, ?, 1)",
        [email, nombre, hashed, rol])).insertId;
    }
    const colegioId = (await tx.run("INSERT INTO colegio (nombre) VALUES (?)", ["I.E.P. Colegio Demo – UGEL 03"])).insertId;
    await tx.run("INSERT INTO configriesgo (id, umbral_amarillo, umbral_rojo) VALUES (1, 0.4, 0.7)");

    const aulasDef = [["3° A", 3, "A", "tutor1@edutrack.pe"], ["3° B", 3, "B", "tutor2@edutrack.pe"],
      ["4° A", 4, "A", "tutor3@edutrack.pe"]];
    const dia = hoy();
    const inicioBimestre = sumarDias(dia, -40);
    const apoderados = { 1: "padre@edutrack.pe", [2 * alumnosPorAula + 1]: "padre2@edutrack.pe" };
    const notas = [];
    const tareas = [];
    const asistencias = [];
    const conductas = [];
    const encuestas = [];
    const eventos = [];
    let contador = 0;

    for (const [nombreAula, grado, seccion, tutor] of aulasDef) {
      const aulaId = (await tx.run("INSERT INTO aula (nombre, grado, seccion, colegio_id, tutor_id) VALUES (?, ?, ?, ?, ?)",
        [nombreAula, grado, seccion, colegioId, usuarios[tutor]])).insertId;
      const cursos = [];
      for (const [i, nombre] of CURSOS.entries()) {
        const docente = usuarios[i % 2 === 0 ? "docente1@edutrack.pe" : "docente2@edutrack.pe"];
        cursos.push({ id: (await tx.run("INSERT INTO curso (nombre, aula_id, docente_id) VALUES (?, ?, ?)",
          [nombre, aulaId, docente])).insertId, nombre });
      }
      for (const c of cursos) {
        eventos.push([aulaId, c.id, `Evaluación bimestral de ${c.nombre}`, sumarDias(dia, rng.randint(3, 25))]);
      }

      for (let k = 0; k < alumnosPorAula; k += 1) {
        contador += 1;
        const perfil = rng.random(); // < 0.25 = perfil en riesgo
        const enRiesgo = perfil < 0.25;
        const base = enRiesgo ? rng.uniform(7, 11.5) : rng.uniform(11, 18);
        const codigo = `A${String(contador).padStart(4, "0")}`;
        const estId = (await tx.run(
          "INSERT INTO estudiante (codigo, nombres, apellidos, aula_id, apoderado_id) VALUES (?, ?, ?, ?, ?)",
          [codigo, rng.choice(NOMBRES), `${rng.choice(APELLIDOS)} ${rng.choice(APELLIDOS)}`, aulaId,
            apoderados[contador] ? usuarios[apoderados[contador]] : null])).insertId;

        for (const [i, c] of cursos.entries()) {
          notas.push([estId, c.id, 1, r1(Math.min(20, Math.max(0, rng.gauss(base, 1.5))))]);
          for (let t = 0; t < 3; t += 1) {
            tareas.push([estId, c.id, `Tarea ${t + 1} de ${c.nombre}`, sumarDias(inicioBimestre, 10 * (t + 1)),
              rng.random() > (enRiesgo ? 0.5 : 0.1) ? 1 : 0]);
          }
          // RF-11: una tarea próxima por curso.
          tareas.push([estId, c.id, `Tarea 4 de ${c.nombre}`, sumarDias(dia, 1 + (i % 7)), 0]);
        }
        const probFalta = enRiesgo ? 0.2 : 0.04;
        for (let d = 0; d < 30; d += 1) {
          const fecha = sumarDias(inicioBimestre, d);
          if (diaSemana(fecha) < 5) asistencias.push([estId, fecha, rng.random() > probFalta ? 1 : 0]);
        }
        const valorConducta = enRiesgo && rng.random() < 0.5 ? rng.choice([2, 3]) : 1;
        conductas.push([estId, 1, valorConducta, OBSERVACIONES_TUTOR[valorConducta]]);
        if (rng.random() < 0.8) { // 80 % de apoderados respondió la encuesta
          encuestas.push([estId, r1(enRiesgo ? rng.uniform(0, 3) : rng.uniform(3, 10)), rng.choice([1, 2, 3]),
            rng.random() > 0.2 ? 1 : 0, rng.choice([1, 2, 3]), enRiesgo ? rng.choice([1, 2]) : rng.choice([2, 3]), ahoraDb()]);
        }
      }
    }

    await insertarVarios(tx, "eventocalendario", ["aula_id", "curso_id", "titulo", "fecha"], eventos);
    await insertarVarios(tx, "nota", ["estudiante_id", "curso_id", "bimestre", "valor"], notas);
    await insertarVarios(tx, "tarea", ["estudiante_id", "curso_id", "titulo", "fecha_entrega", "entregada"], tareas);
    await insertarVarios(tx, "asistencia", ["estudiante_id", "fecha", "presente"], asistencias);
    await insertarVarios(tx, "conducta", ["estudiante_id", "bimestre", "valor", "observacion"], conductas);
    await insertarVarios(tx, "encuestasociofamiliar", ["estudiante_id", "horas_estudio", "nivel_edu_padres",
      "acceso_tecnologia", "tiempo_disponible_padres", "comunicacion_familiar", "fecha"], encuestas);
    return { usuarios: USUARIOS.length, aulas: aulasDef.length, estudiantes: contador };
  });
}

module.exports = { USUARIOS, poblar, crearAzar };
