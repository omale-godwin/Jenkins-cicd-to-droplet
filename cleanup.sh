#!/bin/bash
echo "Cleaning up Docker environment..."

# Stop and remove all containers
docker-compose -f docker/dev/docker-compose.dev.yml down

# Remove orphaned containers
docker rm -f $(docker ps -aq) 2>/dev/null || true

# Clean volumes and networks
docker volume prune -f
docker network prune -f

# Kill any processes using our ports
for port in 3001 3002 3003; do
    pid=$(lsof -ti :$port)
    if [ ! -z "$pid" ]; then
        echo "Killing process $pid using port $port"
        kill -9 $pid
    fi
done

echo "Cleanup complete!"