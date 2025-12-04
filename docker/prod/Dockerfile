# Production Dockerfile - Multi-stage build
FROM node:lts-alpine3.22 AS builder

WORKDIR /app

# Copy package files and configuration
COPY package*.json ./
COPY nx.json ./
COPY tsconfig.base.json ./

# Install dependencies
RUN npm ci --only=production && npm cache clean --force

# Copy source code
COPY . .

# Build all applications
RUN npx nx run-many --target=build --all --configuration=production

# Runtime stage
FROM node:lts-alpine3.22 AS runtime

RUN apk add --no-cache tini
ENTRYPOINT ["/sbin/tini", "--"]

WORKDIR /app

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S terra_user -u 1001 -G nodejs

# Copy built applications and dependencies
COPY --from=builder --chown=terra_user:nodejs /app/dist ./dist
COPY --from=builder --chown=terra_user:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=terra_user:nodejs /app/package*.json ./

# Switch to non-root user
USER terra_user

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:${PORT}/health', (res) => { process.exit(res.statusCode === 200 ? 0 : 1) })"

EXPOSE 3001 3002 3003

CMD ["node", "dist/apps/admin-team-service/main.js"]