# Deploy HMap Online

HMap now has two pieces:

- Frontend: `index.html`, `styles.css`, and `app.js`
- Online solver API: `backend/main.py`, powered by FastAPI and OR-Tools

Use the Docker deployment for the full online OR-Tools experience. Static-only hosting works, but it will use the browser preview fallback instead of the Python solver API.

## Render

1. Push this folder to a GitHub repository.
2. Create a new Render Blueprint from the repository.
3. Render will detect `render.yaml`, build the `Dockerfile`, and expose the app.
4. Open the Render URL and check `/api/health`.

## Railway or Fly.io

Deploy the included `Dockerfile`.

The container starts:

```bash
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

## Local Production Check

If you have Python available:

```bash
pip install -r requirements.txt
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

Then open:

```text
http://localhost:8000
```

## API

Health:

```text
GET /api/health
```

Optimize:

```text
POST /api/optimize
```

The frontend sends normalized `shifts`, generated bid candidates, FT/PT hourly rates, `mode`, and `timeLimitSeconds`.
