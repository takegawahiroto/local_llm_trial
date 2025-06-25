import { defineDynamoDBTableWithSK } from "@repo/shared/infra/dynamodb";

export const UserTable = defineDynamoDBTableWithSK({
  AttributeDefinitions: [
    { AttributeName: "userId", AttributeType: "S" },
    { AttributeName: "SK", AttributeType: "S" },
  ],
  KeySchema: [
    { AttributeName: "userId", KeyType: "HASH" },
    { AttributeName: "SK", KeyType: "RANGE" },
  ],
});

export const DocumentTable = defineDynamoDBTableWithSK({
  AttributeDefinitions: [
    { AttributeName: "id", AttributeType: "S" },
    { AttributeName: "SK", AttributeType: "S" },
    { AttributeName: "ownerId", AttributeType: "S" },
    { AttributeName: "uploadedAt", AttributeType: "S" },
  ],
  KeySchema: [
    { AttributeName: "id", KeyType: "HASH" },
    { AttributeName: "SK", KeyType: "RANGE" },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: "OwnerDocumentsIndex",
      KeySchema: [
        { AttributeName: "ownerId", KeyType: "HASH" },
        { AttributeName: "uploadedAt", KeyType: "RANGE" },
      ],
      Projection: { ProjectionType: "ALL" },
    },
  ],
});

export const ChatSessionTable = defineDynamoDBTableWithSK({
  AttributeDefinitions: [
    { AttributeName: "id", AttributeType: "S" },
    { AttributeName: "SK", AttributeType: "S" },
    { AttributeName: "userId", AttributeType: "S" },
    { AttributeName: "lastUpdatedAt", AttributeType: "S" },
    { AttributeName: "userId#documentId", AttributeType: "S" },
  ],
  KeySchema: [
    { AttributeName: "id", KeyType: "HASH" },
    { AttributeName: "SK", KeyType: "RANGE" },
  ],
  GlobalSecondaryIndexes: [
    {
      IndexName: "UserSessionsIndex",
      KeySchema: [
        { AttributeName: "userId", KeyType: "HASH" },
        { AttributeName: "lastUpdatedAt", KeyType: "RANGE" },
      ],
      Projection: { ProjectionType: "ALL" },
    },
    {
      IndexName: "UserDocumentSessionsIndex",
      KeySchema: [
        { AttributeName: "userId#documentId", KeyType: "HASH" },
        { AttributeName: "lastUpdatedAt", KeyType: "RANGE" },
      ],
      Projection: { ProjectionType: "ALL" },
    },
  ],
});

export const ChatMessageTable = defineDynamoDBTableWithSK({
  AttributeDefinitions: [
    { AttributeName: "sessionId", AttributeType: "S" },
    { AttributeName: "SK", AttributeType: "S" },
  ],
  KeySchema: [
    { AttributeName: "sessionId", KeyType: "HASH" },
    { AttributeName: "SK", KeyType: "RANGE" },
  ],
});
