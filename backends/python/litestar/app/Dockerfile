FROM python:3.14.11-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py start.sh ./
EXPOSE 8000
CMD ["sh", "start.sh"]
