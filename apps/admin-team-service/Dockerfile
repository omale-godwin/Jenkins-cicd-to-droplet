# Multi-stage build for adminteam-service
FROM node:lts-alpine3.22 AS builder

WORKDIR /app

# Copy package files and configuration
COPY package*.json ./
COPY nx.json ./
COPY tsconfig.base.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Build specific service
RUN npx nx build admin-team-service --configuration=production

# Runtime stage
FROM node:lts-alpine3.22 AS runtime

RUN apk add --no-cache tini
ENTRYPOINT ["/sbin/tini", "--"]

WORKDIR /app

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodeuser -u 1001 -G nodejs

# Create necessary directories with proper permissions
RUN mkdir -p /app/src && chown -R nodeuser:nodejs /app/src

# Copy only the built service and production dependencies
COPY --from=builder --chown=nodeuser:nodejs /app/dist/apps/admin-team-service ./
COPY --from=builder --chown=nodeuser:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nodeuser:nodejs /app/package*.json ./

# Ensure the user has write access to necessary directories
RUN chown -R nodeuser:nodejs /app

# Switch to non-root user
USER nodeuser

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:3001/health', (res) => { process.exit(res.statusCode === 200 ? 0 : 1) })"

EXPOSE 3001

CMD ["node", "main.js"]