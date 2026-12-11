FROM node:24-alpine3.22 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .

FROM node:24-alpine3.22 AS runner
WORKDIR /app
RUN addgroup --system --gid 1001 appgroup && \
    adduser --system --uid 1001 -G appgroup appuser
COPY --from=builder /app/ ./
# /data is the platform's persistent volume (state.json lives there)
USER appuser
EXPOSE 5000
ENV PORT=5000
ENV HOST=0.0.0.0
CMD ["node", "server.js"]
