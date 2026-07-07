-- CreateTable
CREATE TABLE "sso_sessions" (
    "id" UUID NOT NULL,
    "browser_token" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "last_used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sso_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sso_sessions_browser_token_idx" ON "sso_sessions"("browser_token");

-- CreateIndex
CREATE INDEX "sso_sessions_user_id_idx" ON "sso_sessions"("user_id");

-- CreateIndex
CREATE INDEX "sso_sessions_expires_at_idx" ON "sso_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "sso_sessions_browser_token_user_id_key" ON "sso_sessions"("browser_token", "user_id");

-- AddForeignKey
ALTER TABLE "sso_sessions" ADD CONSTRAINT "sso_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
