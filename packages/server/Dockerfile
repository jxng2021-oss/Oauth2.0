FROM node:20-alpine
WORKDIR /app

# Copy root configs
COPY package*.json tsconfig.base.json ./

# Copy server-specific files
COPY packages/server/package*.json ./packages/server/
COPY packages/server/prisma ./packages/server/prisma/

# Install dependencies for the whole workspace
RUN npm install

# Generate Prisma (must be in the server directory)
RUN cd packages/server && npx prisma generate

# Copy everything else
COPY . .

# Build the server. prisma.config.ts requires DATABASE_URL even though generating the client
# never connects; pass a placeholder for this step only, so the image does not carry it and the
# real value must come from the runtime environment.
RUN cd packages/server && DATABASE_URL="postgresql://build:build@localhost:5432/build" npm run build

EXPOSE 4000

RUN npm install -g tsx

WORKDIR /app/packages/server

# Run migrations and start
CMD ["sh", "-c", "npx prisma migrate deploy && tsx src/index.ts"]
