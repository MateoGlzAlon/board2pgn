# Reads the game of a video: everything it needs is inside.
FROM node:22-slim AS chess
WORKDIR /chess
RUN npm install --no-audit --no-fund chess.js@1.4.0

FROM python:3.13-slim AS reader
RUN pip install --no-cache-dir numpy opencv-python-headless onnxruntime
COPY --from=chess /usr/local/bin/node /usr/local/bin/node
COPY --from=chess /chess/node_modules /node_modules
# The rules of the game are those of the app
COPY --from=src rules.js /src/
WORKDIR /model
COPY board.py read.py pgn.mjs search.mjs squares.onnx ./
ENTRYPOINT ["python", "read.py"]

# Trains and tries the square reader. CPU only: Docker on a Mac has no GPU.
FROM python:3.13-slim AS trainer
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install --no-cache-dir numpy opencv-python-headless onnx onnxruntime
WORKDIR /model
COPY *.py ./
ENV PYTHONUNBUFFERED=1
