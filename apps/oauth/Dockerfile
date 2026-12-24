FROM node:25-alpine
WORKDIR /app

# 1. Copy root configs
COPY package*.json tsconfig.base.json ./

# 2. Copy the oauth app folder structure (Note: NO leading slash)
COPY apps/oauth/package*.json ./apps/oauth/

# 3. Install dependencies
RUN npm install

# 4. Copy the rest of the workspace
COPY . .

ENV DATABASE_URL="postgresql://db:db@127.0.0.1:5432/db"

ENV PRISMA_GENERATE_SKIP_DB_CHECK=true
ENV PRISMA_SKIP_POSTINSTALL_GENERATE=true

ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

ARG NEXT_PUBLIC_ACCOUNTS_URL
ENV NEXT_PUBLIC_ACCOUNTS_URL=$NEXT_PUBLIC_ACCOUNTS_URL

# 5. Build the oauth app
WORKDIR /app/apps/oauth
RUN npm run build
WORKDIR /app

# Run as the image's unprivileged "node" user (uid 1000; numeric so runAsNonRoot can verify it); it only needs to write Next's runtime cache.
RUN chown -R 1000:1000 /app/apps/oauth/.next
# Hardening: pick up Alpine security fixes, and drop npm/npx/corepack from the runtime image. The
# containers start with plain `node`, so the package manager (and the CVEs in the copy bundled with
# the node base image) has no reason to ship.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
USER 1000:1000

EXPOSE 3002

# Start command
WORKDIR /app/apps/oauth
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3002"]
