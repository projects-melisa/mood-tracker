// Deletes every *@rasa.test user and prints the remaining row counts. Run: node tests/integration/cleanup.ts
import { sweepAllAndCount } from "./setup.ts";

console.log(JSON.stringify(await sweepAllAndCount(), null, 2));
