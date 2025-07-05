#!/usr/bin/env node

import { execSync } from "child_process";
import { join } from "path";
import { existsSync } from "fs";

interface GeneratePythonTypesOptions {
  pythonProject: string;
  fastApiApp: string;
  outputFile: string;
  pythonExecutable?: string;
  openapiTypescriptVersion?: string;
}

/**
 * Generate TypeScript types from FastAPI application
 */
function generatePythonTypes({
  pythonProject,
  fastApiApp,
  outputFile,
  pythonExecutable = "uv run python",
  openapiTypescriptVersion = "latest",
}: GeneratePythonTypesOptions): void {
  const scriptPath = join(process.cwd(), "scripts", "fastapi-to-ts.py");
  
  if (!existsSync(scriptPath)) {
    throw new Error(`fastapi-to-ts.py not found at ${scriptPath}`);
  }

  if (!existsSync(pythonProject)) {
    throw new Error(`Python project not found at ${pythonProject}`);
  }

  const args = [
    scriptPath,
    "--pyproj", pythonProject,
    "--app", fastApiApp,
    "--output", outputFile,
    "--openapi-typescript-version", openapiTypescriptVersion,
    "--python-exec", ".venv/bin/python",
  ];

  console.log(`🐍 Generating TypeScript types from FastAPI app: ${fastApiApp}`);
  console.log(`📁 Python project: ${pythonProject}`);
  console.log(`📄 Output file: ${outputFile}`);
  
  try {
    execSync(`python ${args.join(" ")}`, { 
      stdio: "inherit",
      cwd: process.cwd(),
    });
    console.log(`✅ Successfully generated TypeScript types at ${outputFile}`);
  } catch (error) {
    console.error(`❌ Failed to generate TypeScript types:`, error);
    process.exit(1);
  }
}

/**
 * Generate types for all Python APIs
 */
function generateAllPythonTypes(): void {
  console.log("🚀 Generating TypeScript types for all Python APIs...");

  // Python API types
  generatePythonTypes({
    pythonProject: "apps/python-api",
    fastApiApp: "api_algo.app:app",
    outputFile: "packages/core/src/infra/ports/python-api-types.gen.ts",
  });

  console.log("✨ All Python API types generated successfully");
}

/**
 * Main CLI function
 */
function main(): void {
  const args = process.argv.slice(2);
  const command = args[0];

  switch (command) {
    case "python-api": {
      // For now, let's create a simpler direct approach
      console.log("🐍 Generating Python API types...");
      try {
        execSync("cd apps/python-api && ENVIRONMENT=dummy uv run python -c \"from api_algo.app import app; import json; import sys; print(json.dumps(app.openapi(), indent=2), file=open('../../packages/core/src/infra/ports/python-api-openapi.json', 'w'))\"", {
          stdio: "pipe",
        });
        
        execSync("npx openapi-typescript packages/core/src/infra/ports/python-api-openapi.json --output packages/core/src/infra/ports/python-api-types.gen.ts", {
          stdio: "inherit",
        });
        
        console.log("✅ Python API types generated successfully");
      } catch (error) {
        console.error("❌ Failed to generate Python API types:", error);
        process.exit(1);
      }
      break;
    }

    case "all": {
      generateAllPythonTypes();
      break;
    }

    case "custom": {
      const pythonProject = args[1];
      const fastApiApp = args[2];
      const outputFile = args[3];
      
      if (!pythonProject || !fastApiApp || !outputFile) {
        console.error("Usage: generate-python-types custom <pythonProject> <fastApiApp> <outputFile>");
        console.error("Example: generate-python-types custom apps/python-api api_algo.app:app output.ts");
        process.exit(1);
      }

      generatePythonTypes({
        pythonProject,
        fastApiApp,
        outputFile,
      });
      break;
    }

    default:
      console.log("Python API TypeScript types generator");
      console.log("");
      console.log("Usage:");
      console.log("  generate-python-types python-api          - Generate types for Python API");
      console.log("  generate-python-types all                 - Generate types for all Python APIs");
      console.log("  generate-python-types custom <proj> <app> <output> - Generate custom types");
      console.log("");
      console.log("Examples:");
      console.log("  generate-python-types python-api");
      console.log("  generate-python-types custom apps/python-api api_algo.app:app types.ts");
      process.exit(1);
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { generatePythonTypes, generateAllPythonTypes };