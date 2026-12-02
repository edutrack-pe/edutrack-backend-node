# Plan de pruebas · edutrack-backend-node

## 1. Objetivo
Verificar que la API cumple las historias de usuario HU01–HU11, los requisitos RF‑01 a RF‑11 y los no funcionales
RNF‑01 (rendimiento) y RNF‑03 (seguridad), con el mismo contrato que consume `edutrack-frontend`.

## 2. Niveles de prueba

| Nivel | Herramienta | Qué cubre | Dónde |
|---|---|---|---|
| Unitarias | Jest | Fechas, validación (zod), DDL de MySQL/SQLite, cliente ML (fetch simulado), pautas, configuración, pool de bcrypt | `tests/unidades.test.js` |
| Integración de API | Jest + Supertest | Cada ruta con base real (SQLite en memoria o MySQL) y ML simulado: permisos por rol, validaciones, reglas de negocio | `tests/*.test.js` |
| Base de datos | Jest con `TEST_DATABASE_URL` | La misma suite sobre MySQL 8 | CI (`pruebas-mysql`) y local |
| Punta a punta (E2E) | Playwright | Navegador → frontend → este backend → `edutrack-ml` con el Random Forest real | `edutrack-frontend/e2e-integral` |
| Carga | Locust | 30 usuarios concurrentes, 3 min, roles con pesos realistas | `tests/performance/locustfile.py` |
| Seguridad de dependencias | npm audit | Vulnerabilidades conocidas | CI manual / local |
| Estático | ESLint | Errores de código | CI |

**ML simulado en integración:** devuelve `p = (16 − promedio) / 8` acotado a [0, 1]. Así las pruebas son deterministas y
no dependen de un servicio externo. El modelo real se ejercita en el E2E y en la prueba de carga.

## 3. Criterios
- **Entrada:** la HU cumple la DoR y tiene criterios de aceptación verificables.
- **Salida (DoD):** pruebas en verde, cobertura > 70 % (umbral en `package.json` → `jest.coverageThreshold`; el CI falla si baja), lint sin errores y 0 vulnerabilidades en dependencias de producción.
- Una HU se considera **cumplida** solo si todos sus criterios de aceptación tienen una prueba automatizada que pasa.

## 4. Entornos
| Entorno | Base | ML | Uso |
|---|---|---|---|
| Pruebas | SQLite en memoria (`node:sqlite`) | Simulado | `npm test`, CI |
| Pruebas MySQL | MySQL 8.0 efímero | Simulado | CI `pruebas-mysql`; local con `TEST_DATABASE_URL` |
| Integral | SQLite en archivo con `npm run seed` (90 estudiantes sintéticos) | `edutrack-ml` real en :8001 | E2E y carga |

Solo datos **sintéticos** (Ley N.° 29733). Ninguna prueba se ejecuta contra producción.

## 5. Cómo reproducir
```bash
npm ci
npm run lint
npm test                                                   # 83 pruebas + cobertura
TEST_DATABASE_URL=mysql://root:clave@127.0.0.1:3306/edutrack_test npx jest --runInBand --coverage=false

# Integral: edutrack-ml en :8001, este backend en :8000 con seed, frontend con VITE_USE_MOCKS=false
npm run seed && npm start
# en edutrack-frontend:
E2E_PASSWORD=<SEED_DEFAULT_PASSWORD> npx playwright test -c playwright.integral.config.ts
# carga (pip install locust==2.32.4):
EDUTRACK_PASSWORD=<SEED_DEFAULT_PASSWORD> locust -f tests/performance/locustfile.py --headless -u 30 -r 5 -t 3m \
  --host http://localhost:8000 --csv reports/locust --html reports/locust.html
```
