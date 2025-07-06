#!/usr/bin/env node

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generatePydanticSettings } from "./config-generator.js";

interface CliOptions {
  schemaFile: string;
  schemaVar: string;
  outputFile: string;
  className?: string;
}

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);

  let schemaFile = "config-schema.ts";
  let schemaVar = "configSchema";
  let outputFile = "";
  let className = "Settings";

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--schema-file":
      case "-f":
        schemaFile = args[++i];
        break;
      case "--schema-var":
      case "-v":
        schemaVar = args[++i];
        break;
      case "--output":
      case "-o":
        outputFile = args[++i];
        break;
      case "--class-name":
      case "-c":
        className = args[++i];
        break;
      case "--help":
      case "-h":
        console.log(`
Usage: pydantic-cli [options]

Options:
  -f, --schema-file <file>    Zod schema file path (default: config-schema.ts)
  -v, --schema-var <var>      Schema variable name in the file (default: configSchema)
  -o, --output <file>         Output Python file path (default: output to stdout)
  -c, --class-name <name>     Pydantic class name (default: Settings)
  -h, --help                  Show help

Example:
  pydantic-cli -f ./config-schema.ts -v configSchema -o ./settings.py
        `);
        process.exit(0);
    }
  }

  return { schemaFile, schemaVar, outputFile, className };
}

async function main() {
  const options = parseArgs();

  try {
    const schemaPath = resolve(options.schemaFile);
    const schemaModule = await import(schemaPath);
    const schema = schemaModule[options.schemaVar];

    if (!schema) {
      throw new Error(`Schema variable "${options.schemaVar}" not found in ${options.schemaFile}`);
    }

    process.stderr.write(
      `Generating Pydantic settings from schema "${options.schemaVar}" in ${options.schemaFile}... \n`,
    );
    const pydanticCode = generatePydanticSettings(schema, options.className);

    if (!options.outputFile) {
      process.stdout.write(pydanticCode);
    } else {
      const outputPath = resolve(options.outputFile);
      writeFileSync(outputPath, pydanticCode);
      process.stderr.write(`Pydantic settings generated: ${outputPath}\n`);
    }
  } catch (error) {
    process.stderr.write(`Error:${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

main();
