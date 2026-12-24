import "dotenv/config";
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// DESTRUCTIVE — DO NOT RUN WITHOUT CONFIRMING WITH THE TEAM FIRST.
//
// This drops the ENTIRE database behind DATABASE_URL, then rebuilds it from
// scratch by replaying every migration in prisma/migrations against the
// current prisma/schema.prisma (enums + models), and finally reseeds it.
//
// Usage: tsx scripts/reset-database.ts
//   (not wired into package.json on purpose — run explicitly and deliberately)

const serverRoot = path.resolve(__dirname, "..");

function run(command: string) {
    console.log(`\n$ ${command}`);
    execSync(command, { cwd: serverRoot, stdio: "inherit" });
}

async function main() {
    if (!process.env.DATABASE_URL) {
        throw new Error("DATABASE_URL is not set — refusing to reset an unknown database.");
    }

    console.log("=".repeat(60));
    console.log("DESTRUCTIVE OPERATION: this will DROP the entire database");
    console.log(`Target: ${process.env.DATABASE_URL}`);
    console.log("=".repeat(60));

    // 1. Drop the database, recreate it, and replay every migration in
    //    prisma/migrations against the fresh database. `migrate reset` also
    //    validates the replayed schema still matches prisma/schema.prisma.
    run("npx prisma migrate reset --force");

    // 2. Regenerate the Prisma Client from the current schema.prisma so
    //    enums/models in src/generated/prisma are in sync with the DB.
    run("npx prisma generate");

    // 3. Reseed baseline data.
    run("npx tsx prisma/seed.ts");

    console.log("\nDatabase reset complete.");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
