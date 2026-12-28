# Trains and runs the square reader. CPU only: Docker on a Mac has no GPU.
FROM python:3.13-slim
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install --no-cache-dir numpy opencv-python-headless onnx onnxruntime
WORKDIR /model
COPY *.py ./
ENV PYTHONUNBUFFERED=1
