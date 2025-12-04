#!/bin/bash

echo "Building Nx workspace for production..."
npx nx run-many --target=build --all --configuration=production

echo "Building Docker images..."
docker-compose -f docker/prod/docker-compose.prod.yml build

echo "Production build completed!"