# Reporte de defectos

Severidad: **Alta** (incumple un criterio de aceptación o un RNF), **Media** (comportamiento incorrecto con alternativa), **Baja** (calidad o mantenimiento).

## Encontrados en este backend (Node.js) y corregidos
| ID | Área | Severidad | Descripción | Corrección | Verificación |
|---|---|---|---|---|---|
| DN‑01 | RNF‑01 | Alta | Login con p95 de 11 s bajo 30 usuarios: bcrypt bloqueaba el hilo de Node | Pool de hilos `worker_threads` (`bcrypt-pool.js`) → p95 990 ms | `PERFORMANCE_REPORT.md`, `unidades.test.js` |
| DN‑02 | Seguridad | Alta | 10 vulnerabilidades en dependencias de producción (6 altas: express/body-parser, multer, mysql2, zod, path-to-regexp) | Actualización de versiones, migración a zod 4 y `overrides` de uuid → 0 | `evidencias/seguridad/` |
| DN‑03 | RF‑02 / RF‑08 / RF‑10 | Media | Las validaciones de promedio, acuerdos y umbrales devolvían un segundo error «Tipo de dato inválido» además del mensaje esperado | Validación en dos pasos (`refine` + `pipe`) | `academico.test.js`, `tutoria.test.js`, `riesgo.test.js` |

## Defectos del prototipo (FastAPI) cuyas correcciones incorpora este backend
Se detectaron en la versión inicial del proyecto. Este backend implementa el comportamiento ya corregido y una prueba
lo verifica.

| ID | Historia | Defecto original | Verificación en este repo |
|---|---|---|---|
| D‑01 | HU01 | El token duraba 120 min (se requieren 8 h) | `auth.test.js` «el token dura 8 horas y lleva el rol» |
| D‑02 | HU03 | Carga no transaccional | `ingesta.test.js` «un error en la fila 12 detiene toda la carga» |
| D‑03 | HU03 | Notas duplicadas | `ingesta.test.js` duplicados y reimportación; restricción única en BD |
| D‑04 | HU04 | Factores iguales para todos | Los entrega `edutrack-ml` por estudiante (oclusión); E2E Esc. 4b |
| D‑05 | HU04 | Sin VIF, SMOTE ni validación cruzada | Corregido en `edutrack-ml` |
| D‑06 | HU06 | Recalcular duplicaba alertas (riesgo R20) | `riesgo.test.js` «alertas sin duplicados…» |
| D‑09 | RNF‑01 | Predicción de aula con p95 2,9 s | Optimización en `edutrack-ml`; aquí p95 410 ms |
| D‑11 | HU03 | Sin límite de tamaño de archivo | `ingesta.test.js` «más de 5 MB: 413» |
| D‑13 | Seguridad | Conexión a MySQL sin TLS | `DATABASE_SSL_CA` / `?ssl_ca=` en `conexion.js` |

## Abiertos
| ID | Área | Severidad | Descripción | Plan |
|---|---|---|---|---|
| O‑02 | Seguridad | Media | Sin límite de intentos de login | Agregar *rate limiting* antes de producción |
| O‑04 | Seguridad | Media | Token en `localStorage` (frontend) | Migrar a cookie `HttpOnly` |
| O‑05 | Despliegue | Alta | Sin evidencia de AWS EC2/RDS configurado | No se declara como hecho |
| O‑06 | HU03 | Baja | El informe asigna la carga masiva al Analista; por decisión del equipo la hace el Docente | Actualizar el informe o revertir la regla |
| O‑07 | HU04 | Media | Modelo entrenado solo con datos sintéticos | Validar con datos reales anonimizados y consentimiento |
| O‑08 | Seguridad | Media | Cifrado en reposo sin evidencia | Activar cifrado KMS en RDS al crear la instancia |
| O‑09 | Seguridad | Baja | 10 vulnerabilidades moderadas solo en herramientas de prueba (Jest) | Actualizar cuando Jest publique la corrección |
