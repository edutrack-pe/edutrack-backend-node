# Matriz de trazabilidad · requisitos → pruebas → evidencia

Archivos de prueba en `tests/`. «E2E Esc. n» = escenario del E2E integral (`evidencias/e2e-integral/`).

| Requisito | Criterio verificado | Pruebas (Jest) | E2E | Estado |
|---|---|---|---|---|
| HU01 · RF‑01 Autenticación JWT + RBAC | Token de 8 h con rol; correo normalizado; credenciales erradas → 401; sin token / token vencido o alterado → 401; rol sin permiso → 403; usuario desactivado no entra | `auth.test.js` (10 casos) | Esc. 1 | ✅ |
| HU02 · RF‑02 Registro y ficha | Alta con código normalizado; edición persistente; duplicado 409; validaciones 422; tutor solo corrige nombres y solo de su aula; ficha con asistencia, conducta, tareas vencidas, predicción y pautas; auditoría | `estudiantes.test.js`, `academico.test.js` | Esc. 2 | ✅ |
| RF‑02 Promedio bimestral obligatorio | `{}`, `null` y `""` → «El campo Promedio Bimestral es obligatorio» | `academico.test.js` | Esc. 9 | ✅ |
| HU03 · RF‑03 Carga masiva CSV/XLSX | Transaccional (error en fila 12 → 0 filas); validación por fila; duplicados; formato no permitido; vacío; sin columnas; > 5 MB → 413; solo docente; asistencias | `ingesta.test.js` (12 casos, 21 variantes) | Esc. 3 | ✅ |
| HU04 · RF‑04 Predicción | Sin notas del bimestre → 422 sin llamar al ML; resumen por aula; la probabilidad sube al bajar notas; historial | `riesgo.test.js` | Esc. 4a, 4b | ✅ |
| HU05 · RF‑05 Dashboard | Totales, evaluados, sin calcular, porcentajes, asistencia, histograma de notas; filtros grado/sección; tutor solo su aula | `riesgo.test.js` | Esc. 5 | ✅ |
| HU06 · RF‑06 Alertas | Mensaje «El estudiante … ha ingresado a nivel de Riesgo Alto.»; sin duplicados al recalcular (R20); aislamiento entre tutores (404); marcar leída | `riesgo.test.js` | Esc. 6 | ✅ |
| HU07 · RF‑07 Portal familiar | El padre ve solo a su hijo(a) (403 en los demás); pautas sin lenguaje estigmatizante | `estudiantes.test.js`, `riesgo.test.js` | Esc. 7 | ✅ |
| HU08 · RF‑08 Actas | «Complete la descripción de los acuerdos…»; estado En Seguimiento/Cumplido; permisos | `tutoria.test.js` | Esc. 9 | ✅ |
| HU09 · RF‑09 Reporte PDF | `inline; filename="reporte_bimestral_AAAA_<aula>.pdf"`; sin datos → 404 | `riesgo.test.js` | Esc. 9 | ✅ |
| HU10 · RF‑10 Umbrales | 1,5 / −0,1 / "abc" → «El umbral debe ser un valor decimal entre 0.0 y 1.0»; amarillo < rojo; solo analista; el ML recibe los umbrales vigentes | `riesgo.test.js` | Esc. 9 | ✅ |
| HU11 · RF‑11 Tareas y avisos a 8 días | Tareas futuras no cuentan como no entregadas; entrega solo por el docente del curso; avisos «Aviso preventivo…» / «Tarea pendiente…» dentro de 8 días | `tutoria.test.js`, `estudiantes.test.js` | Esc. 8 | ✅ |
| RNF‑01 Rendimiento | p95 ≤ 2 s con 30 usuarios | Locust | — | ✅ local ([PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)) |
| RNF‑03 Seguridad | JWT, bcrypt, RBAC, cabeceras (helmet), CORS restringido, TLS hacia MySQL, 0 vulnerabilidades en producción | `auth.test.js`, `unidades.test.js`, npm audit | Esc. 1 | ✅ parcial ([SECURITY_REPORT.md](SECURITY_REPORT.md)) |
| Persistencia MySQL | Misma suite sobre MySQL 8 | Todas con `TEST_DATABASE_URL` | — | ✅ |
