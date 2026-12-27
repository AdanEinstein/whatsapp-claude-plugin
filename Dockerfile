# Transcrição local de áudio: compila o whisper.cpp e baixa o modelo. Mesma base da imagem final,
# para o binário achar as mesmas bibliotecas.
FROM node:26-slim AS whisper
ARG WHISPER_REF=v1.9.6
# tiny | base | small | medium: maior entende melhor e demora mais. `small` é o piso para português.
ARG WHISPER_MODEL=small
RUN apt-get update && apt-get install -y --no-install-recommends \
      git ca-certificates curl cmake build-essential && rm -rf /var/lib/apt/lists/*
# GGML_NATIVE=OFF: sem instruções exclusivas da CPU que compilou, a imagem roda em outra máquina.
RUN git clone --depth 1 --branch ${WHISPER_REF} https://github.com/ggml-org/whisper.cpp /whisper \
 && cd /whisper \
 && cmake -B build -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF \
 && cmake --build build -j --config Release --target whisper-cli \
 && sh ./models/download-ggml-model.sh ${WHISPER_MODEL} \
 && mv models/ggml-${WHISPER_MODEL}.bin /whisper/model.bin

# O código vai para a imagem empacotado e minificado num arquivo só, sem o fonte TypeScript.
# Dificulta a leitura por quem baixar a imagem; não é proteção: dá para desfazer.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY src ./src
RUN npm run build

FROM node:26-slim
ENV NODE_ENV=production WHATSAPP_DATA_DIR=/data PORT=8080 WHATSAPP_PORT=8080 HOST=0.0.0.0 \
    WHATSAPP_WHISPER_MODEL=/opt/whisper/model.bin
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=whisper /whisper/build/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper /whisper/model.bin /opt/whisper/model.bin
WORKDIR /app
COPY package.json package-lock.json ./
# /data criado com dono `node` para o volume nomeado herdar a permissão.
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY painel ./painel
# Motor `claude -p` (sem chave de API): só entra na imagem com --build-arg CLAUDE_CLI=1.
ARG CLAUDE_CLI=
RUN if [ -n "$CLAUDE_CLI" ]; then npm install -g @anthropic-ai/claude-code && npm cache clean --force; fi
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/server.js"]
