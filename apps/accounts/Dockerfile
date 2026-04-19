FROM node:20-alpine
WORKDIR /app

# 1. Copy root configs
COPY package*.json tsconfig.base.json ./

# 2. Copy the accounts app folder structure (Note: NO leading slash)
COPY apps/accounts/package*.json ./apps/accounts/

# 3. Install dependencies
RUN npm install

# 4. Copy the rest of the workspace
COPY . .

ENV DATABASE_URL="postgresql://db:db@127.0.0.1:5432/db"

ENV PRISMA_GENERATE_SKIP_DB_CHECK=true
ENV PRISMA_SKIP_POSTINSTALL_GENERATE=true

ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# 5. Build the accounts app
RUN cd apps/accounts && npm run build

EXPOSE 3000

# Start command
CMD ["npm", "run", "start", "--prefix", "apps/accounts"]
