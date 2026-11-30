import registeredProfiles from "../amplify/deployments/profiles.mjs";

export const deploymentProfilesEnvironmentKey = "AMPLIFY_DEPLOYMENT_PROFILES";
const defaultBranchName = "sandbox";

const profileFields = new Set([
  "gen1Environment", "resourcePhase", "frontendSource", "functionNameSuffix", "appUrl",
  "email", "storage", "backup", "migratedResources", "frontendResources",
]);
const nativeEnvironment = Object.freeze({
  gen1Environment: null,
  resourcePhase: "native",
  frontendSource: "gen2",
});

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertBranchName(branchName) {
  if (branchName !== undefined &&
      (typeof branchName !== "string" || !branchName.trim() || branchName !== branchName.trim())) {
    throw new Error("AWS_BRANCH must be a non-empty branch name without surrounding whitespace");
  }
}

function assertFields(value, fields, label) {
  if (!isRecord(value)) throw new Error(`${label} must be an object`);
  for (const key of Object.keys(value)) {
    if (!fields.has(key)) throw new Error(`${label} has an unknown field: ${key}`);
  }
}

function assertStrings(value, fields, label, { optional = false } = {}) {
  assertFields(value, new Set(fields), label);
  for (const field of fields) {
    if (optional && value[field] === undefined) continue;
    if (typeof value[field] !== "string" || !value[field]) {
      throw new Error(`${label}.${field} must be a non-empty string`);
    }
  }
}

function assertBooleans(value, fields, label) {
  assertFields(value, new Set(fields), label);
  for (const field of fields) {
    if (value[field] !== undefined && typeof value[field] !== "boolean") {
      throw new Error(`${label}.${field} must be a boolean`);
    }
  }
}

export function validateDeploymentProfile(branchName, profile) {
  const label = `Deployment profile "${branchName}"`;
  assertFields(profile, profileFields, label);
  const { resourcePhase, gen1Environment, frontendSource } = profile;
  if (resourcePhase === undefined) {
    if (gen1Environment !== undefined || profile.migratedResources || profile.frontendResources) {
      throw new Error(`${label} must set resourcePhase to use Gen 1 resources`);
    }
    if (frontendSource !== undefined && frontendSource !== "gen2") {
      throw new Error(`${label} without Gen 1 resources must use the Gen 2 frontend`);
    }
  } else {
    if (resourcePhase !== "pre-refactor" && resourcePhase !== "post-refactor") {
      throw new Error(`${label}.resourcePhase must be pre-refactor or post-refactor`);
    }
    if (typeof gen1Environment !== "string" || !gen1Environment) {
      throw new Error(`${label}.gen1Environment is required during a Gen 1 migration`);
    }
    getAmplifyFrontendSource({ resourcePhase, frontendSource });
    if (resourcePhase === "post-refactor" && !profile.migratedResources) {
      throw new Error(`${label} requires migratedResources after refactor`);
    }
    if (profile.frontendResources && resourcePhase !== "post-refactor") {
      throw new Error(`${label}.frontendResources requires the post-refactor phase`);
    }
  }
  if (profile.functionNameSuffix !== undefined &&
      (typeof profile.functionNameSuffix !== "string" ||
        !/^[A-Za-z0-9_-]{1,16}$/.test(profile.functionNameSuffix))) {
    throw new Error(`${label}.functionNameSuffix must be 1-16 letters, digits, - or _`);
  }
  if (profile.appUrl !== undefined &&
      (typeof profile.appUrl !== "string" || !/^https:\/\/[^\s/?#]+(?:\/\S*)?$/.test(profile.appUrl))) {
    throw new Error(`${label}.appUrl must be an HTTPS URL`);
  }
  if (profile.email !== undefined) {
    assertStrings(profile.email, ["from", "fromAddress", "sesIdentity", "region"], `${label}.email`);
  }
  if (profile.storage !== undefined) {
    assertFields(profile.storage, new Set(["namePrefix", "versioning", "uploadsPath"]), `${label}.storage`);
    assertStrings({ namePrefix: profile.storage.namePrefix }, ["namePrefix"], `${label}.storage`,
      { optional: true });
    assertBooleans({ versioning: profile.storage.versioning, uploadsPath: profile.storage.uploadsPath },
      ["versioning", "uploadsPath"], `${label}.storage`);
  }
  if (profile.backup !== undefined) {
    assertBooleans(profile.backup,
      ["keepGen1BackupActive", "selectionS3FullAccess", "enableImportedTablePitr"], `${label}.backup`);
    if (profile.backup.enableImportedTablePitr && !profile.migratedResources) {
      throw new Error(`${label}.backup.enableImportedTablePitr requires migratedResources`);
    }
  }
  if (profile.migratedResources !== undefined) {
    const resources = profile.migratedResources;
    const resourcesLabel = `${label}.migratedResources`;
    assertFields(resources, new Set([
      "modelNameToTableNameMapping", "storageBucketName", "adminQueries", "backup",
    ]), resourcesLabel);
    const tables = resources.modelNameToTableNameMapping;
    if (!isRecord(tables) || Object.keys(tables).length === 0 ||
        Object.values(tables).some((table) => typeof table !== "string" || !table)) {
      throw new Error(`${resourcesLabel}.modelNameToTableNameMapping must map models to table names`);
    }
    assertStrings({ storageBucketName: resources.storageBucketName }, ["storageBucketName"],
      resourcesLabel);
    assertStrings(resources.adminQueries, ["restApiId", "rootResourceId"],
      `${resourcesLabel}.adminQueries`);
    assertStrings(resources.backup, ["vaultName", "keyAdminUserName", "deploymentRoleName"],
      `${resourcesLabel}.backup`);
  }
  if (profile.frontendResources !== undefined) {
    assertStrings(profile.frontendResources, [
      "accountId", "region", "userPoolId", "userPoolClientId", "identityPoolId",
      "storageBucketName", "legacyGraphqlEndpoint", "legacyRestApiId",
    ], `${label}.frontendResources`);
  }
  return profile;
}

function readEnvironmentProfiles(environment) {
  const value = environment?.[deploymentProfilesEnvironmentKey];
  if (value === undefined || value === "") return {};
  let profiles;
  try {
    profiles = JSON.parse(value);
  } catch {
    throw new Error(`${deploymentProfilesEnvironmentKey} must be JSON keyed by branch name`);
  }
  if (!isRecord(profiles)) {
    throw new Error(`${deploymentProfilesEnvironmentKey} must be JSON keyed by branch name`);
  }
  return profiles;
}

export function getDeploymentProfiles(environment = globalThis.process?.env) {
  const overrides = readEnvironmentProfiles(environment);
  const profiles = Object.create(null);
  for (const source of [registeredProfiles, overrides]) {
    for (const branchName of Object.keys(source)) {
      assertBranchName(branchName);
      profiles[branchName] = Object.freeze(validateDeploymentProfile(branchName, source[branchName]));
    }
  }
  return Object.freeze(profiles);
}

export function getDeploymentProfile(branchName, environment) {
  assertBranchName(branchName);
  const profiles = getDeploymentProfiles(environment);
  const key = branchName ?? defaultBranchName;
  return Object.hasOwn(profiles, key) ? profiles[key] : Object.freeze({});
}

export function getAmplifyFrontendSource({ resourcePhase, frontendSource }) {
  if (frontendSource !== "gen1" && frontendSource !== "gen2") {
    throw new Error("Frontend source must be gen1 or gen2");
  }
  if (frontendSource === "gen2" && resourcePhase !== "post-refactor" && resourcePhase !== "native") {
    throw new Error("Gen 2 frontend requires completed refactor and post-refactor deployment");
  }
  if (frontendSource === "gen1" && resourcePhase === "native") {
    throw new Error("Gen 1 frontend requires a Gen 1 environment");
  }
  return frontendSource;
}

export function getAmplifyMigrationEnvironment(branchName, environment) {
  const profile = getDeploymentProfile(branchName, environment);
  if (profile.resourcePhase === undefined) return nativeEnvironment;
  return Object.freeze({
    gen1Environment: profile.gen1Environment,
    resourcePhase: profile.resourcePhase,
    frontendSource: profile.frontendSource,
  });
}

export function isProductionDeployment(branchName) {
  return branchName === "main";
}

export function isProductionParallelDeployment(branchName, environment) {
  return branchName === "main" &&
    getAmplifyMigrationEnvironment(branchName, environment).resourcePhase === "pre-refactor";
}
