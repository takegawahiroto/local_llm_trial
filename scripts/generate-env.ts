#!/usr/bin/env node

import { writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { EnvironmentConfigs } from "../config/environments.js";

type EnvironmentMode = "development" | "production" | "test" | "docker";
type ServiceType = "nodeApi" | "pythonApi" | "documentParser" | "frontend" | "localstack";

interface GenerateEnvOptions {
  mode: EnvironmentMode;
  service?: ServiceType;
  outputDir?: string;
  requiredSecrets?: Record<string, string>;
}

/**
 * Convert environment object to .env file content
 */
function objectToEnvContent(envObject: Record<string, any>): string {
  return Object.entries(envObject)
    .map(([key, value]) => {
      if (value === undefined || value === null) {
        return `# ${key}=`;
      }
      
      // Handle boolean values
      if (typeof value === "boolean") {
        return `${key}=${value.toString()}`;
      }
      
      // Handle string values that need quotes
      const stringValue = String(value);
      if (stringValue.includes(" ") || stringValue.includes("\n")) {
        return `${key}="${stringValue}"`;
      }
      
      return `${key}=${stringValue}`;
    })
    .join("\n");
}

/**
 * Generate .env file for a specific service and mode
 */
function generateServiceEnv(
  mode: EnvironmentMode,
  service: ServiceType,
  outputDir: string,
  requiredSecrets: Record<string, string> = {}
): void {
  const config = EnvironmentConfigs[mode];
  
  if (!config || !(service in config)) {
    throw new Error(`Configuration not found for mode: ${mode}, service: ${service}`);
  }

  const serviceConfig = (config as any)[service];
  
  // Merge with required secrets
  const finalConfig = {
    ...serviceConfig,
    ...requiredSecrets,
  };

  const envContent = objectToEnvContent(finalConfig);
  const envHeader = `# Generated environment file for ${service} in ${mode} mode
# Generated at: ${new Date().toISOString()}
# DO NOT EDIT MANUALLY - This file is auto-generated

`;

  const filename = service === "localstack" ? ".env.localstack" : `.env.${mode}`;
  const filepath = join(outputDir, filename);
  
  // Ensure output directory exists
  mkdirSync(outputDir, { recursive: true });
  
  writeFileSync(filepath, envHeader + envContent);
  console.log(`✅ Generated ${filepath}`);
}

/**
 * Generate Docker Compose environment file
 */
function generateDockerComposeEnv(
  mode: EnvironmentMode,
  outputDir: string,
  requiredSecrets: Record<string, string> = {}
): void {
  const config = EnvironmentConfigs[mode];
  
  if (!config) {
    throw new Error(`Configuration not found for mode: ${mode}`);
  }

  // Combine all service configurations for docker-compose
  const dockerConfig = {
    // Common AWS settings
    AWS_REGION: "ap-northeast-1",
    AWS_ACCESS_KEY_ID: "test",
    AWS_SECRET_ACCESS_KEY: "test",
    
    // Service-specific settings from docker config
    ...(mode === "docker" ? (config as any).localstack : {}),
    ...(mode === "docker" ? (config as any).nodeApi : {}),
    ...(mode === "docker" ? (config as any).pythonApi : {}),
    ...(mode === "docker" ? (config as any).documentParser : {}),
    ...(mode === "docker" ? (config as any).frontend : {}),
    
    // Override with secrets
    ...requiredSecrets,
  };

  const envContent = objectToEnvContent(dockerConfig);
  const envHeader = `# Generated Docker Compose environment file for ${mode} mode
# Generated at: ${new Date().toISOString()}
# DO NOT EDIT MANUALLY - This file is auto-generated

`;

  const filepath = join(outputDir, ".env");
  
  // Ensure output directory exists
  mkdirSync(outputDir, { recursive: true });
  
  writeFileSync(filepath, envHeader + envContent);
  console.log(`✅ Generated Docker Compose ${filepath}`);
}

/**
 * Generate environment template files
 */
function generateEnvTemplate(service: ServiceType, outputDir: string): void {
  // Define required secrets that need to be filled manually
  const secretTemplates: Record<ServiceType, Record<string, string>> = {
    nodeApi: {
      AZURE_OPENAI_API_KEY: "your-azure-openai-api-key",
      AZURE_OPENAI_ENDPOINT: "https://your-azure-openai-endpoint.openai.azure.com/",
      AZURE_SPEECH_API_KEY: "your-azure-speech-api-key",
    },
    pythonApi: {
      AZURE_OPENAI_API_KEY: "your-azure-openai-api-key",
      AZURE_OPENAI_ENDPOINT: "https://your-azure-openai-endpoint.openai.azure.com/",
    },
    documentParser: {},
    frontend: {},
    localstack: {},
  };

  const secrets = secretTemplates[service] || {};
  const envContent = objectToEnvContent(secrets);
  const templateHeader = `# Environment template for ${service}
# Copy this file to .env.local and fill in the required values
# Generated at: ${new Date().toISOString()}

`;

  const filepath = join(outputDir, `.env.${service}.template`);
  
  // Ensure output directory exists
  mkdirSync(outputDir, { recursive: true });
  
  writeFileSync(filepath, templateHeader + envContent);
  console.log(`✅ Generated template ${filepath}`);
}

/**
 * Main CLI function
 */
function main(): void {
  const args = process.argv.slice(2);
  const command = args[0];

  switch (command) {
    case "service": {
      const mode = args[1] as EnvironmentMode;
      const service = args[2] as ServiceType;
      const outputDir = args[3] || ".";
      
      if (!mode || !service) {
        console.error("Usage: generate-env service <mode> <service> [outputDir]");
        console.error("Modes: development, production, test, docker");
        console.error("Services: nodeApi, pythonApi, documentParser, frontend, localstack");
        process.exit(1);
      }

      // Load secrets from .env.local if exists
      let requiredSecrets = {};
      try {
        // This would be implemented to read from secure sources in production
        requiredSecrets = {};
      } catch {
        // Ignore if no secrets file
      }

      generateServiceEnv(mode, service, outputDir, requiredSecrets);
      break;
    }

    case "docker": {
      const mode = (args[1] as EnvironmentMode) || "docker";
      const outputDir = args[2] || ".";
      
      generateDockerComposeEnv(mode, outputDir);
      break;
    }

    case "template": {
      const service = args[1] as ServiceType;
      const outputDir = args[2] || ".";
      
      if (!service) {
        console.error("Usage: generate-env template <service> [outputDir]");
        console.error("Services: nodeApi, pythonApi, documentParser, frontend, localstack");
        process.exit(1);
      }

      generateEnvTemplate(service, outputDir);
      break;
    }

    case "all": {
      const mode = (args[1] as EnvironmentMode) || "development";
      const outputDir = args[2] || ".";
      
      console.log(`🚀 Generating all environment files for ${mode} mode...`);
      
      // Generate for each service
      const services: ServiceType[] = ["nodeApi", "pythonApi", "documentParser", "frontend"];
      
      const serviceMap: Record<ServiceType, string> = {
        "nodeApi": "api",
        "pythonApi": "python-api", 
        "documentParser": "document-parser",
        "frontend": "front",
        "localstack": "localstack"
      };
      
      services.forEach(service => {
        try {
          const dirName = serviceMap[service];
          generateServiceEnv(mode, service, join(outputDir, `apps/${dirName}`));
        } catch (error) {
          console.warn(`⚠️  Warning: Could not generate for ${service}: ${error}`);
        }
      });
      
      // Generate docker-compose env
      if (mode === "docker" || mode === "development") {
        generateDockerComposeEnv(mode, outputDir);
      }
      
      console.log(`✨ All environment files generated for ${mode} mode`);
      break;
    }

    default:
      console.log("Environment file generator");
      console.log("");
      console.log("Usage:");
      console.log("  generate-env service <mode> <service> [outputDir]  - Generate .env for specific service");
      console.log("  generate-env docker [mode] [outputDir]             - Generate docker-compose .env");
      console.log("  generate-env template <service> [outputDir]        - Generate .env template");
      console.log("  generate-env all [mode] [outputDir]                - Generate all .env files");
      console.log("");
      console.log("Modes: development, production, test, docker");
      console.log("Services: nodeApi, pythonApi, documentParser, frontend, localstack");
      process.exit(1);
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { generateServiceEnv, generateDockerComposeEnv, generateEnvTemplate };