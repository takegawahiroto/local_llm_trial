#!/usr/bin/env node
import { createApp } from "./index.js";
import * as path from "node:path";

type App = Awaited<ReturnType<typeof createApp>>;

const showUsage = () => {
  console.log(`
Usage: typed-api-cli generate-python-client [options]

Options:
  -o, --output <path>        Output file path for the generated Python client (required)
  -f, --file <path>          Path to the file containing the app (required)
  -v, --variable <name>      Variable name of the app (default: "app")
  -c, --client-name <name>   Name of the generated client class (default: "InternalAPI")
  -h, --help                 Show this help message

Examples:
  typed-api-cli generate-python-client -o ./client.py -f ./my-app.js
  typed-api-cli generate-python-client -o ./client.py -f ./my-app.js -v myApp -c MyClient
`);
};

const parseArgs = (args: string[]) => {
  const options: {
    output?: string;
    file?: string;
    variable: string;
    clientName: string;
  } = {
    variable: "app",
    clientName: "InternalAPI",
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === "-h" || arg === "--help") {
      showUsage();
      process.exit(0);
    } else if (arg === "-o" || arg === "--output") {
      options.output = args[++i];
    } else if (arg === "-f" || arg === "--file") {
      options.file = args[++i];
    } else if (arg === "-v" || arg === "--variable") {
      options.variable = args[++i];
    } else if (arg === "-c" || arg === "--client-name") {
      options.clientName = args[++i];
    }
  }

  return options;
};

const main = async () => {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args[0] === "-h" || args[0] === "--help") {
    showUsage();
    process.exit(0);
  }

  if (args[0] !== "generate-python-client") {
    console.error("❌ Unknown command:", args[0]);
    showUsage();
    process.exit(1);
  }

  const options = parseArgs(args.slice(1));

  if (!options.output) {
    console.error("❌ Missing required option: --output");
    showUsage();
    process.exit(1);
  }

  if (!options.file) {
    console.error("❌ Missing required option: --file");
    showUsage();
    process.exit(1);
  }

  try {
    const { output, file, variable, clientName } = options;
    
    // Resolve the app file path
    const appFilePath = path.resolve(file);
    
    // Dynamically import the app
    const module = await import(appFilePath);
    const appInstance = module[variable];
    
    if (!appInstance) {
      throw new Error(`Variable "${variable}" not found in ${appFilePath}`);
    }
    
    // Generate Python client
    await appInstance.generatePythonClient(output, { clientName });
    
    console.log(`✅ Python client generated successfully at: ${output}`);
  } catch (error) {
    console.error(`❌ Error generating Python client:`, error);
    process.exit(1);
  }
};

main().catch((error) => {
  console.error("❌ CLI Error:", error);
  process.exit(1);
});
