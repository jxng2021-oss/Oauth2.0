FROM node:20-alpine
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
RUN cd apps/authcore-console && npm run build

EXPOSE 3001

# 6. Start the app
CMD ["npm", "run", "start", "--prefix", "apps/authcore-console"]
