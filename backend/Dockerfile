FROM python:3.13-slim
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_CACHE=1 PATH=/app/.venv/bin:$PATH
RUN pip install --no-cache-dir --root-user-action=ignore uv==0.14.0
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app
# A new `media` volume takes over the owner of this folder.
RUN useradd --system app && install -d -o app /data/media
USER app
EXPOSE 8000
# Only Caddy reaches this port, so its X-Forwarded-For can be trusted.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-server-header"]
