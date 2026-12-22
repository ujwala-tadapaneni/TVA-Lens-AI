FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt requirements-earthengine.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-earthengine.txt

COPY . .

ENV HOST=0.0.0.0
ENV PORT=8000
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')" || exit 1

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

