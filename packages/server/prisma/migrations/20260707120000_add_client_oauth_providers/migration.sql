-- CreateTable
CREATE TABLE "client_oauth_providers" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_client_id" TEXT NOT NULL,
    "provider_client_secret_enc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_oauth_providers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "client_oauth_providers_client_id_provider_key" ON "client_oauth_providers"("client_id", "provider");

-- AddForeignKey
ALTER TABLE "client_oauth_providers" ADD CONSTRAINT "client_oauth_providers_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
