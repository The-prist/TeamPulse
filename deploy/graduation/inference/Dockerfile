FROM node:22-bookworm
WORKDIR /opt/inference
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && apt-get clean
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit --omit=dev && test -d node_modules/@node-llama-cpp/linux-x64
COPY server.mjs rank.mjs ./
USER node
