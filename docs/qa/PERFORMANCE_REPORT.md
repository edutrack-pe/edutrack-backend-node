# Reporte de rendimiento · RNF‑01 (p95 ≤ 2 s)

## Condiciones
| Elemento | Valor |
|---|---|
| Herramienta | Locust 2.32.4, modo *headless* |
| Script | `tests/performance/locustfile.py` (Director ×3, Tutor ×2, Analista ×1, Padre ×1; espera de 1–3 s) |
| Carga | 30 usuarios concurrentes, rampa de 5 usuarios/s, 3 minutos |
| Stack | Este backend (1 proceso Node 24, `NODE_ENV=production`) + SQLite con seed de 90 estudiantes + `edutrack-ml` (modelo `rf-20261127-7734085c`); todo en el mismo equipo |
| Evidencia | `evidencias/rendimiento/{antes,despues}-correccion/locust_stats.csv` y `locust.html` |

> Resultados **indicativos**: un solo equipo genera la carga y atiende las peticiones, sin red real ni RDS.

## Resultado final (después de la corrección DN‑01)
2 631 peticiones, **0 fallos**. Tiempos en milisegundos.

| Endpoint | p50 | p95 | p99 | ¿p95 ≤ 2 000 ms? |
|---|---|---|---|---|
| GET /alertas | 9 | 18 | 25 | ✅ |
| GET /dashboard/resumen | 7 | 15 | 21 | ✅ |
| GET /dashboard/resumen?grado | 7 | 14 | 28 | ✅ |
| GET /estudiantes | 6 | 13 | 28 | ✅ |
| GET /estudiantes/{id} (ficha) | 11 | 19 | 38 | ✅ |
| GET /estudiantes/{id} (padre) | 11 | 20 | 26 | ✅ |
| POST /auth/login (bcrypt, 12 rondas) | 540 | 990 | 1 100 | ✅ |
| POST /predicciones/aula/{id} | 270 | 410 | 560 | ✅ |
| POST /predicciones/estudiante/{id} | 130 | 270 | 360 | ✅ |
| **Agregado** | **10** | **240** | **520** | ✅ |

## Hallazgo y corrección (DN‑01)
En la primera corrida, **POST /auth/login** tenía **p95 de 11 000 ms** (p50 9 800 ms): incumplía RNF‑01. Además
arrastraba al resto de rutas (p99 de `GET /estudiantes` 2 300 ms).

**Causa:** `bcryptjs` es JavaScript puro y cada verificación de 12 rondas ocupa ~470 ms de CPU **en el hilo único de
Node**. Los 30 logins de la rampa se atendían en serie y bloqueaban el bucle de eventos.

**Corrección:** `src/servicios/bcrypt-pool.js` ejecuta bcrypt en un pool de hilos (`worker_threads`, hasta 4). El hilo
principal sigue atendiendo y los hashes no cambian (siguen siendo bcrypt `$2b$`, compatibles). 12 verificaciones
simultáneas pasaron de ~5,6 s a 1,65 s.

| POST /auth/login | p50 | p95 | p99 |
|---|---|---|---|
| Antes | 9 800 | 11 000 | 11 000 |
| Después | 540 | 990 | 1 100 |

| Agregado | p50 | p95 | p99 |
|---|---|---|---|
| Antes | 9 | 260 | 9 100 |
| Después | 10 | 240 | 520 |

## Observaciones
- El login es la operación más costosa por diseño: bcrypt de 12 rondas resiste ataques de fuerza bruta.
- Se recomienda repetir la medición en el entorno de despliegue (CloudWatch / k6) cuando exista.
