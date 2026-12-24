FROM node:25-alpine
WORKDIR /app

# 1. Copy root configs
COPY package*.json tsconfig.base.json ./

# 2. Copy console-specific package info
COPY apps/authcore-console/package*.json ./apps/authcore-console/

# 3. Install dependencies (from root to leverage workspace caching)
RUN npm install

# 4. Copy the rest of the source code
COPY . .

ENV DATABASE_URL="postgresql://db:db@127.0.0.1:5432/db"

ENV PRISMA_GENERATE_SKIP_DB_CHECK=true
ENV PRISMA_SKIP_POSTINSTALL_GENERATE=true

ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# 5. Build the console app
WORKDIR /app/apps/authcore-console
RUN npm run build
WORKDIR /app

# Run as the image's unprivileged "node" user (uid 1000; numeric so runAsNonRoot can verify it); it only needs to write Next's runtime cache.
RUN chown -R 1000:1000 /app/apps/authcore-console/.next
# Hardening: pick up Alpine security fixes, and drop npm/npx/corepack from the runtime image. The
# containers start with plain `node`, so the package manager (and the CVEs in the copy bundled with
# the node base image) has no reason to ship.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
USER 1000:1000

EXPOSE 3001

# 6. Start the app
WORKDIR /app/apps/authcore-console
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3001"]
