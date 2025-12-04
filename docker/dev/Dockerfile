# Development Dockerfile
FROM node:lts-alpine3.22 AS development

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY nx.json ./
COPY tsconfig.base.json ./

# Install dependencies
RUN npm ci


COPY . .

# Expose ports
EXPOSE 3001 3002 3003

# Default command (can be overridden in docker-compose)
CMD ["npx", "nx", "serve", "admin-team-service"]