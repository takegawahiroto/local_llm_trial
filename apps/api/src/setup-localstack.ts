#!/usr/bin/env node
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { registerUserAuthInfo } from "@repo/basic-auth";
import { createTablesForTesting } from "@repo/core";
import { DIContainer } from "@repo/shared";
import {
  type ApiDependencies,
  loadApiConfig,
  overrideApiLocalDependencies,
  registerApiDependencies,
} from "./config.js";

const container = new DIContainer();
const config = await loadApiConfig(true);
const deps = registerApiDependencies(container, config);
overrideApiLocalDependencies(container, deps);

const createBucketIfNotExists = async (s3Client: S3Client, bucketName: string) => {
  try {
    await s3Client.send(new CreateBucketCommand({ Bucket: bucketName }));
    console.log(`Bucket ${bucketName} created successfully.`);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "BucketAlreadyExists" || error.name === "BucketAlreadyOwnedByYou")
    ) {
      console.warn(`Bucket ${bucketName} already exists.`);
    } else {
      throw error;
    }
  }
};

export const setupLocalstack = async (registry: ApiDependencies) => {
  try {
    await createTablesForTesting(registry.dynamodbDocClient, config);
  } catch (error) {
    console.error("Error creating test tables:", error);
  }
  try {
    const s3 = new S3Client({
      endpoint: config.s3EndpointUrl,
      forcePathStyle: true,
    });
    createBucketIfNotExists(s3, config.textCorrection.cacheBucketName);
    createBucketIfNotExists(s3, config.documentStorage.bucketName);
  } catch (error) {
    console.error("Error creating test tables:", error);
  }

  try {
    await registerUserAuthInfo({
      input: {
        userId: "pksha",
        username: "pksha",
        password: "pksha1234",
      },
      ...registry,
    });
  } catch {
    console.warn("User auth info already exists, skipping registration.");
  }
};
