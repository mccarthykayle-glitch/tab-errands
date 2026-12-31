// Puts the finished extension in the "extension" folder.
import { cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await rm("extension", { recursive: true, force: true });
await cp("static", "extension", { recursive: true });
const { metafile } = await build({
  entryPoints: ["src/panel.js", "src/background.js"],
  outdir: "extension",
  bundle: true,
  format: "esm",
  target: "chrome116",
  platform: "browser",
  minify: true,
  alias: { standardwebhooks: "./scripts/not-used.js" },
  legalComments: "none",
  metafile: true,
});

// Credits every library that really ended up in the finished files.
const used = new Set();
for (const output of Object.values(metafile.outputs)) {
  for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
    const match = bytesInOutput && file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (match) used.add(match[1]);
  }
}
const credits = [];
for (const folder of [...used].sort()) {
  const { name, version, license } = JSON.parse(await readFile(`${folder}/package.json`, "utf8"));
  const files = (await readdir(folder)).filter((file) => /^(licen[cs]e|notice)/i.test(file)).sort();
  if (!files.length) throw new Error(`No licence file found for ${name}. Add its credit by hand.`);
  const texts = await Promise.all(files.map((file) => readFile(`${folder}/${file}`, "utf8")));
  credits.push([`${name} ${version} (${license})`, "=".repeat(60), ...texts].join("\n\n"));
}
await writeFile("extension/THIRD_PARTY_LICENSES.txt", `Tab Errands includes these open source libraries.\n\n${credits.join("\n\n\n")}`);
