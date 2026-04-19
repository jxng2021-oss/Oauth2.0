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

# Build the server
RUN cd packages/server && npm run build

EXPOSE 4000

RUN npm install -g tsx

WORKDIR /app/packages/server

# Run migrations and start
CMD ["sh", "-c", "npx prisma migrate deploy && tsx src/index.ts"]
