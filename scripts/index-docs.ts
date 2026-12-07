
import { buildSearchIndex } from "../src/search/hybrid-search";

async function main() {
  console.log("Building Python documentation search index...");

  const count = await buildSearchIndex();

  console.log(`Indexed ${count} document chunks.`);
}

main().catch((error) => {
  console.error("Indexing failed:", error);
  process.exitCode = 1;
});
