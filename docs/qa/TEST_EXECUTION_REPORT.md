# Reporte de ejecución de pruebas

**Fecha:** 2 de diciembre de 2026 · **Entorno:** Windows 11, Node.js 24.20.0, MySQL Community Server 8.0.46 (instancia local temporal), `edutrack-ml` con el modelo `rf-20261127-7734085c`.

## 1. Pruebas automatizadas (Jest + Supertest)

| Suite | Casos | SQLite | MySQL 8.0.46 |
|---|---|---|---|
| `auth.test.js` | 10 (14 con variantes) | ✅ | ✅ |
| `estudiantes.test.js` | 8 (14) | ✅ | ✅ |
| `academico.test.js` | 6 | ✅ | ✅ |
| `ingesta.test.js` | 12 (21) | ✅ | ✅ |
| `riesgo.test.js` | 9 | ✅ | ✅ |
| `tutoria.test.js` | 4 | ✅ | ✅ |
| `unidades.test.js` | 13 (15) | ✅ | ✅ (13 de 15, ver nota) |
| **Total** | **83 pruebas** | **83/83** | **81/81** |

La corrida en MySQL se hizo antes de agregar las 2 pruebas unitarias del pool de bcrypt, que no usan la base de datos.
Evidencia: `evidencias/base-datos/jest-mysql.txt` y `mysql-servidor.txt` (17 tablas, InnoDB, `utf8mb4`).
El CI de GitHub Actions repite ambas corridas en cada *push* (job `pruebas-mysql` con un MySQL 8.0 efímero).

## 2. Cobertura (IND‑05, meta > 70 %)

| Métrica | Resultado |
|---|---|
| Líneas | **93,99 %** (1 143 / 1 216) |
| Sentencias | 92,8 % |
| Funciones | 93,03 % |
| Ramas | 79,67 % |

El umbral está en `package.json` (`coverageThreshold`: 70 % líneas, sentencias y funciones; 60 % ramas): si la cobertura
baja, `npm test` y el CI fallan.

Módulos con menor cobertura y motivo:
- `src/db/conexion.js` (54 %): la rama de MySQL no se mide en la corrida con SQLite; se ejercita en la corrida MySQL.
- `src/errores.js` (60 %): ramas de errores de integridad propias de MySQL.
- `src/servicios/bcrypt-trabajador.js`: excluido de la medición porque corre en otro hilo (la herramienta no puede
  instrumentarlo); su comportamiento lo verifican las pruebas del pool en `unidades.test.js`.

## 3. E2E integral (sin mocks)

Navegador (Chromium) → `edutrack-frontend` (Vite, `VITE_USE_MOCKS=false`) → **este backend** → `edutrack-ml` con el Random Forest real.

**Resultado: 10/10 escenarios aprobados** (1,2 min). Evidencia: `evidencias/e2e-integral/resultado-playwright.txt` y capturas `escenario-*.png`
(el escenario 4a es solo de API y no genera captura).

| Esc. | Historia | Resultado |
|---|---|---|
| 1 | HU01 autenticación, sesión y control de acceso | ✅ |
| 2 | HU02 registrar, editar y persistir un estudiante | ✅ |
| 3 | HU03 carga transaccional de notas (CSV) | ✅ |
| 4a | HU04 sin notas del bimestre no se predice | ✅ |
| 4b | HU04 predicción con el Random Forest real | ✅ |
| 5 | HU05 dashboard consistente con filtros | ✅ |
| 6 | HU06 alertas al tutor del aula, sin fugas a otros tutores | ✅ |
| 7 | HU07 portal familiar con recomendaciones y aislamiento | ✅ |
| 8 | RF‑11 tareas, entrega por el docente y avisos de 8 días | ✅ |
| 9 | RF‑08, RF‑09 y RF‑10 mensajes de validación y reporte bimestral | ✅ |

## 4. Otros
- **Rendimiento:** ver [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).
- **Seguridad:** ver [SECURITY_REPORT.md](SECURITY_REPORT.md).
- **Lint (ESLint):** 0 errores.
