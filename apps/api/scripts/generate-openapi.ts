import { writeFileSync } from "fs";
import { internalApiApp } from "../src/internal-api.js";

// Generate OpenAPI spec
const spec = internalApiApp.getOpenAPIDocument({
  openapi: "3.0.0",
  info: {
    title: "Internal API",
    version: "1.0.0",
  }
});
const specString = JSON.stringify(spec, null, 2);

// Write to specs directory
writeFileSync("../../specs/internal-api.v1.json", specString);
console.log("OpenAPI spec generated at specs/internal-api.v1.json");
