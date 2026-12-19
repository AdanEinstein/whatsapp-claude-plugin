FROM node:26-slim
ENV NODE_ENV=production WHATSAPP_DATA_DIR=/data PORT=8080 HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
# /data criado com dono `node` para o volume nomeado herdar a permissão.
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY src ./src
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/server.ts"]
