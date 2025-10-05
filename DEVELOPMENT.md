# Scripts for quick development setup

## Install all dependencies

npm install

## Start development (run both in separate terminals)

npm run dev --workspace=apps/frontend &
npm run dev --workspace=apps/api-worker &

## Build all applications

npm run build

## Deploy to production

npm run deploy:frontend
npm run deploy:worker

## Quick environment setup

echo "Setting up environment files..."
cp apps/frontend/.env.example apps/frontend/.env.local
cp apps/api-worker/.dev.vars.example apps/api-worker/.dev.vars
echo "Environment files created! Edit them with your tokens."

## Test individual components

# Frontend only (works without API)

cd apps/frontend && npm run dev

# API Worker tests (requires environment)

cd apps/api-worker && npm run dev
