# Aseguramiento de la calidad · edutrack-backend-node

Evidencia de QA del backend oficial de EduTrack (Node.js/Express). Todas las cifras de esta carpeta se midieron
**sobre este repositorio**; no se copiaron del prototipo en FastAPI.

| Documento | Contenido |
|---|---|
| [TEST_PLAN.md](TEST_PLAN.md) | Estrategia, niveles de prueba, entornos y cómo reproducir |
| [TRACEABILITY_MATRIX.md](TRACEABILITY_MATRIX.md) | Cada HU / RF / RNF con sus pruebas y su evidencia |
| [TEST_EXECUTION_REPORT.md](TEST_EXECUTION_REPORT.md) | Resultados: pruebas, cobertura, MySQL y E2E integral |
| [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) | RNF‑01 (p95 ≤ 2 s) con Locust, antes y después de la corrección DN‑01 |
| [SECURITY_REPORT.md](SECURITY_REPORT.md) | Controles de seguridad y auditoría de dependencias |
| [DEFECT_REPORT.md](DEFECT_REPORT.md) | Defectos encontrados, corregidos y abiertos |
| [evidencias/](evidencias) | CSV y HTML de Locust, capturas del E2E, salidas de npm audit y de la suite en MySQL |

## Resumen (2 de diciembre de 2026)

| Indicador | Meta | Resultado | Estado |
|---|---|---|---|
| Pruebas automatizadas (Jest + Supertest) | 100 % aprobadas | **83/83** en SQLite; **81/81** de API en MySQL 8.0.46 | ✅ |
| IND‑05 Cobertura | > 70 % | **93,99 % líneas** · 92,8 % sentencias · 93,03 % funciones · 79,67 % ramas | ✅ |
| E2E integral (frontend + backend Node + ML reales, sin mocks) | Flujo completo | **10/10** escenarios | ✅ |
| RNF‑01 Rendimiento | p95 ≤ 2 s | p95 agregado **240 ms**; máximo **990 ms** (login); 0 fallos en 2 631 peticiones | ✅ local |
| Dependencias de producción | 0 vulnerabilidades | **0** (antes: 10, de ellas 6 altas) | ✅ |
| RNF‑02 Modelo (F1 ≥ 0,75 · AUC > 0,80) | — | Lo certifica `edutrack-ml` (F1 0,755 · AUC 0,923) | ver `edutrack-ml` |
| Despliegue AWS EC2/RDS y cifrado en reposo | — | **Sin evidencia**: no se declara como hecho | ⚠️ abierto |

> Las mediciones son locales (un solo equipo, Windows 11, Node 24.20). No equivalen a una medición en producción.
