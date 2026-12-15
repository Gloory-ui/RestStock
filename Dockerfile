FROM node:24-alpine AS frontend
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app/server
ENV NODE_ENV=production
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node server/ ./
COPY --from=frontend /app/client/dist /app/client/dist
USER node
CMD ["sh", "-c", "npm run db:setup && exec node src/index.js"]
