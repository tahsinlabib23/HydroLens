FROM node:22-slim AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY canalwatchai ./canalwatchai
COPY scripts ./scripts
COPY index.html styles.css bangladesh-map.js app.js README.md model_manifest.json ./
COPY --from=frontend-builder /frontend/dist ./frontend/dist

RUN mkdir -p /app/.data
EXPOSE 8000
CMD ["uvicorn", "canalwatchai.main:app", "--host", "0.0.0.0", "--port", "8000"]
