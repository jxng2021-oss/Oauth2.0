// Formats (or with --check, verifies) every file git knows about that Prettier supports.
// Files come from `git ls-files` rather than Prettier's own directory walk, so the result is the
// same on every machine (on some Windows setups the directory walk silently skips files).
//   node scripts/format.mjs          rewrite files
//   node scripts/format.mjs --check  list unformatted files and exit 1
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import * as prettier from "prettier";

const check = process.argv.includes("--check");
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
})
    .split("\0")
    .filter((f) => /\.[cm]?[jt]sx?$|\.(css|json|jsonc|ya?ml)$/.test(f));

const unformatted = [];
let count = 0;
for (const file of files) {
    const info = await prettier.getFileInfo(file, { ignorePath: ".prettierignore" });
    if (info.ignored || !info.inferredParser) continue;
    const source = await readFile(file, "utf8").catch(() => null);
    if (source === null) continue; // deleted in the working tree
    const options = { ...(await prettier.resolveConfig(file)), filepath: file };
    count++;
    if (check) {
        if (!(await prettier.check(source, options))) unformatted.push(file);
    } else {
        const output = await prettier.format(source, options);
        if (output !== source) await writeFile(file, output);
    }
}

if (unformatted.length) {
    console.error(unformatted.join("\n"));
    console.error(`\n${unformatted.length} file(s) are not formatted. Run: npm run format`);
    process.exit(1);
}
console.log(check ? `All ${count} files are formatted.` : `Formatted ${count} files.`);
