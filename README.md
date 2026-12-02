# edutrack-backend-node

API REST de gestión de **EduTrack** (alerta temprana del riesgo de desaprobación y deserción escolar) en
**Node.js + Express**: es el backend oficial del proyecto. Reemplaza al prototipo inicial en Python/FastAPI con el mismo
contrato: 37 rutas bajo `/api` más `GET /health`, con los mismos cuerpos, códigos de estado y mensajes. Así,
`edutrack-frontend` y `edutrack-ml` funcionan sin ningún cambio.

**Stack:** Node.js 24 · Express 4 · MySQL 8 (`mysql2`) o SQLite (`node:sqlite`) · JWT (HS256) + RBAC · bcrypt (pool de hilos) · zod 4 · PDFKit · ExcelJS · Jest + Supertest · Locust

```mermaid
flowchart LR
    U[Navegador] -->|HTTPS| F[edutrack-frontend<br/>React]
    F -->|/api| B[edutrack-backend-node<br/>Express]
    B -->|/predict/batch · /modelo| M[edutrack-ml<br/>FastAPI + Random Forest]
    B -->|SQL| R[(MySQL 8 · o SQLite en desarrollo)]
```

## Inicio rápido (SQLite, sin Docker)

Requisitos: Node.js ≥ 22.13 (recomendado 24). Para las predicciones necesitas `edutrack-ml` en el puerto 8001.

```bash
npm ci
cp .env.example .env        # define SEED_DEFAULT_PASSWORD y JWT_SECRET
npm run seed                # 1 colegio, 3 aulas, 90 estudiantes, 1 usuario por rol (datos sintéticos)
npm start                   # http://localhost:8000/health
```

Para usar el frontend contra esta API: en `edutrack-frontend`, `VITE_USE_MOCKS=false` y `VITE_API_URL=http://localhost:8000/api`.

### Con MySQL

```bash
DATABASE_URL=mysql://usuario:clave@localhost:3306/edutrack npm run seed
DATABASE_URL=mysql://usuario:clave@localhost:3306/edutrack npm start
```

Las tablas se crean al arrancar (`CREATE TABLE IF NOT EXISTS`, InnoDB, `utf8mb4`). Para TLS (p. ej. AWS RDS) indica la CA en
`DATABASE_SSL_CA` o en la URL (`?ssl_ca=/certs/global-bundle.pem`).

### Con Docker

```bash
docker build -t edutrack-backend-node .
docker run --rm -p 8000:8000 --env-file .env edutrack-backend-node
```

## Variables de entorno

| Variable | Por defecto | Uso |
|---|---|---|
| `DATABASE_URL` | `sqlite:./edutrack.db` | `sqlite:…`, `sqlite::memory:` o `mysql://…` |
| `DATABASE_SSL_CA` | vacío | Certificado de la CA para TLS hacia MySQL |
| `JWT_SECRET` | valor inseguro de desarrollo | **Obligatorio en producción** (`NODE_ENV=production` no arranca sin él) |
| `JWT_EXPIRES_MINUTES` | `480` | Duración de la sesión (8 horas) |
| `ML_SERVICE_URL` | `http://localhost:8001` | URL de `edutrack-ml` |
| `CORS_ORIGINS` | `http://localhost:5173` | Orígenes permitidos, separados por comas |
| `SEED_DEFAULT_PASSWORD` | — | Contraseña de los usuarios demo (mín. 8 caracteres) |
| `PORT` | `8000` | Puerto HTTP |

## Usuarios demo (`npm run seed`)

Todos usan la contraseña de `SEED_DEFAULT_PASSWORD`. Son datos **sintéticos**: nunca cargues datos reales de menores en
entornos de desarrollo (Ley N° 29733).

| Email | Rol | Ve |
|---|---|---|
| director@edutrack.pe | director | todo el colegio |
| analista@edutrack.pe | analista | todo; registro de estudiantes, predicción, umbrales |
| tutor1@edutrack.pe · tutor2@ · tutor3@ | tutor | aula 3° A · 3° B · 4° A |
| docente1@edutrack.pe | docente | Matemática y Ciencia y Tecnología en todas las aulas |
| docente2@edutrack.pe | docente | Comunicación e Inglés en todas las aulas |
| padre@edutrack.pe · padre2@ | padre | solo su hijo(a) |

## Rutas (todas bajo `/api`)

| Método y ruta | Roles |
|---|---|
| `POST /auth/login` (formulario `username`, `password`) · `GET /auth/me` | público · autenticado |
| `GET /aulas` · `GET /cursos` · `GET /estudiantes` · `GET /estudiantes/:id` | autenticado (según alcance) |
| `GET /apoderados` · `POST /estudiantes` | director, analista |
| `PUT /estudiantes/:id` | director, analista, tutor (solo nombres) |
| `GET /notas` · `POST /notas` · `PUT /notas/:id` | autenticado · docente del curso |
| `PUT /conducta` | tutor, docente |
| `GET /asistencias` · `POST /asistencias` | autenticado · tutor, docente |
| `GET /ingesta/plantilla` · `POST /ingesta/csv` (CSV/XLSX, máx. 5 MB) | público · docente |
| `POST /encuestas` | padre, analista, tutor |
| `POST /predicciones/aula/:id` · `POST /predicciones/estudiante/:id` · `GET /predicciones/estudiante/:id` | analista, director, tutor · autenticado |
| `GET /dashboard/resumen` | director, tutor, analista, docente |
| `GET /alertas` · `GET /alertas/:id` · `PATCH /alertas/:id/leer` | tutor (las suyas), director |
| `GET /reportes/aula/:id/pdf` | director, tutor |
| `GET /modelo` · `GET /config/riesgo` · `PUT /config/riesgo` | director, analista · analista |
| `GET /actas` · `POST /actas` · `PATCH /actas/:id/estado` | tutor, director · tutor |
| `GET /calendario` · `POST /calendario` | autenticado · docente, tutor, director |
| `GET /tareas` · `PATCH /tareas/:id/entrega` · `GET /avisos` | autenticado · docente · padre |

Errores con la forma de FastAPI: `{"detail": "mensaje"}` o, en validaciones (422), `{"detail": [{"loc", "msg", "type"}]}`.

## Pruebas y calidad

```bash
npm run lint
npm test                                            # Jest + Supertest sobre SQLite en memoria, con cobertura (umbral 70 %)
TEST_DATABASE_URL=mysql://root:clave@127.0.0.1:3306/edutrack_test npx jest --runInBand --coverage=false
```

83 pruebas (HU01–HU11, RF-01 a RF-11 e ingesta) con un cliente ML simulado; no llaman a servicios externos. El CI
(`.github/workflows/ci.yml`) ejecuta lint, pruebas con cobertura y la suite completa contra un MySQL 8.0 efímero.
No hay ningún flujo de despliegue en este repositorio.

**Evidencia de QA:** [`docs/qa/`](docs/qa) — plan de pruebas, matriz de trazabilidad, ejecución (83/83, cobertura 93,99 %,
E2E integral 10/10), rendimiento con Locust (p95 agregado 240 ms), seguridad (0 vulnerabilidades en producción) y defectos.
Archivos de ejemplo para la carga masiva en [`docs/ejemplos-carga/`](docs/ejemplos-carga).

## Diferencias con el prototipo en Python (FastAPI)

- **Migraciones:** no usa Alembic; el esquema se crea con `CREATE TABLE IF NOT EXISTS` al arrancar. Sobre una base ya
  creada por el backend Python no altera columnas existentes.
- **Documentación interactiva:** no expone `/docs` (Swagger) ni `/openapi.json`.
- **SQLite:** usa el módulo integrado `node:sqlite` (experimental en Node 22–24); en producción se recomienda MySQL.
- El resto (contrato, reglas de negocio, mensajes, cálculo de features para `edutrack-ml`) replica al backend original.
