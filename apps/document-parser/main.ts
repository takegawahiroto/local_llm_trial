import { registerDynamoDbDependencies, loadProdConfig } from "@repo/core";
import { runDocumentParser } from "@repo/python-document-parser";
import { bindPartial, DIContainer } from "@repo/shared";
import { updateAnalysisResult } from "@repo/core";

if (!process.env.SSM_PARAMETER_NAME) {
  throw new Error("SSM_PARAMETER_NAME environment variable is not set.");
}

const container = new DIContainer();
const config = await loadProdConfig({
  ssmParameterName: process.env.SSM_PARAMETER_NAME,
});
const deps = registerDynamoDbDependencies(container, config);

runDocumentParser(
  bindPartial(updateAnalysisResult, {
    documentRepository: await container.resolve(deps.documentRepository),
    transactionManager: await container.resolve(deps.transactionManager),
  })
)
