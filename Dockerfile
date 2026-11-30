# Stage 1: Build React + Vite production bundle
FROM node:20-alpine AS frontend-builder

WORKDIR /frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build

# Stage 2: FastAPI backend serving both /api/* and built React SPA
FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    FRONTEND_DIST_DIR=/app/frontend_dist \
    DATA_DIR=/app/data \
    RAW_DIR=/app/data/raw \
    PROCESSED_DIR=/app/data/processed \
    FIXTURES_DIR=/app/data/fixtures \
    STATE_DB_PATH=/app/data/state.sqlite \
    DUCKDB_PATH=/app/data/market.duckdb \
    TSETMC_USE_FIXTURES=false

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY src ./src
COPY --from=frontend-builder /frontend/dist ./frontend_dist

RUN mkdir -p /app/data/raw /app/data/processed /app/data/fixtures

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD python3 -m src.healthcheck

CMD ["sh", "-c", "uvicorn src.api:app --host 0.0.0.0 --port ${PORT:-8000}"]
