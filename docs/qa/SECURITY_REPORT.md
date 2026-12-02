# Reporte de seguridad · RNF‑03 y Ley N.° 29733

Alcance: código y dependencias de este repositorio. **No** incluye pruebas de penetración ni revisión de
infraestructura AWS (no hay evidencia de despliegue).

## Controles verificados
| Control | Implementación | Verificación |
|---|---|---|
| Autenticación | JWT HS256 de 8 h; `JWT_SECRET` obligatorio en producción (no arranca con el valor por defecto) | `auth.test.js`, `unidades.test.js` |
| Contraseñas | bcrypt de 12 rondas (en un pool de hilos, DN‑01) | `unidades.test.js` |
| Autorización (RBAC) | `requiereRol(...)` por ruta + alcance por aula, curso o hijo | `auth.test.js`, `estudiantes.test.js`, `riesgo.test.js` |
| Aislamiento de datos | Padre solo ve a su hijo(a); tutor solo su aula; alertas ajenas → 404 | `estudiantes.test.js`, `riesgo.test.js`, E2E Esc. 6 y 7 |
| Validación de entrada | zod 4 en cuerpo, query y ruta; JSON inválido → 422; archivos > 5 MB → 413 | todas las suites |
| Cabeceras | helmet (`nosniff`, sin `X-Powered-By`, etc.) | `auth.test.js` |
| CORS | Solo orígenes de `CORS_ORIGINS` | `auth.test.js` |
| Cifrado en tránsito a MySQL | TLS con `DATABASE_SSL_CA` o `?ssl_ca=` | configuración (`src/db/conexion.js`) |
| Secretos | Solo en variables de entorno; `.env` ignorado por Git; sin secretos en el repo | revisión del repositorio |
| Auditoría | Bitácora de ver ficha, crear/editar estudiante y exportar PDF | `estudiantes.test.js` |
| Datos | Solo sintéticos en seed y pruebas | revisión |

## Dependencias (npm audit)
| Momento | Producción | Desarrollo |
|---|---|---|
| Antes (`main`, commit `70c6e2a`) | **10** (6 altas, 4 moderadas) | — |
| Después | **0** | 10 moderadas (glob/minimatch dentro de Jest) |

Correcciones (DN‑02): express 4.22.3, multer 2.5.0, mysql2 3.26.0, csv-parse 7.0.3, zod 4.6.7 (migración de la API
de errores) y `uuid` 11.1.1 forzado con `overrides` para exceljs. Evidencia: `evidencias/seguridad/`.

Las 10 moderadas restantes están solo en herramientas de prueba: no se instalan en la imagen Docker
(`npm ci --omit=dev`) y la versión actual de Jest no las corrige.

## Pendientes (ver DEFECT_REPORT.md)
- Sin límite de intentos de login (O‑02).
- El frontend guarda el token en `localStorage` (O‑04).
- Cifrado en reposo y despliegue en AWS sin evidencia (O‑05, O‑08).
