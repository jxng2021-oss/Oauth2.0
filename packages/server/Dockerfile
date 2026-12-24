FROM node:22-alpine
WORKDIR /app

# Copy root configs
COPY package*.json tsconfig.base.json ./

# Copy server-specific files
COPY packages/server/package*.json ./packages/server/
COPY packages/server/prisma ./packages/server/prisma/

# Install dependencies for the whole workspace
RUN npm install

# Generate Prisma (must be in the server directory)
WORKDIR /app/packages/server
RUN npx prisma generate
WORKDIR /app

# Copy everything else
COPY . .

# Build the server. prisma.config.ts requires DATABASE_URL even though generating the client
# never connects; pass a placeholder for this step only, so the image does not carry it and the
# real value must come from the runtime environment.
WORKDIR /app/packages/server
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" npm run build

EXPOSE 4000

# Hardening: pick up Alpine security fixes, and drop npm/npx/corepack from the runtime image. The
# containers start with plain `node`, so the package manager (and the CVEs in the copy bundled with
# the node base image) has no reason to ship.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

# Run as the image's unprivileged "node" user (uid 1000; numeric so runAsNonRoot can verify it) (the app only reads /app).
USER 1000:1000

# Run migrations and start. prisma and tsx come from node_modules (versions pinned by
# package-lock.json); they are invoked with node directly because npm/npx are removed above.
CMD ["sh", "-c", "node /app/node_modules/prisma/build/index.js migrate deploy && node /app/node_modules/tsx/dist/cli.mjs src/index.ts"]
