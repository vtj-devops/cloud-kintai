export interface AmplifyMigrationEnvironment {
  readonly gen1Environment: string | null;
  readonly resourcePhase: "pre-refactor" | "post-refactor" | "native";
  readonly frontendSource: "gen1" | "gen2";
}

export interface EmailSettings {
  readonly from: string;
  readonly fromAddress: string;
  readonly sesIdentity: string;
  readonly region: string;
}

export interface MigratedGen1Resources {
  readonly modelNameToTableNameMapping: Readonly<Record<string, string>>;
  readonly storageBucketName: string;
  readonly adminQueries: Readonly<{ restApiId: string; rootResourceId: string }>;
  readonly backup: Readonly<{
    vaultName: string;
    keyAdminUserName: string;
    deploymentRoleName: string;
  }>;
}

export interface FrontendResources {
  readonly accountId: string;
  readonly region: string;
  readonly userPoolId: string;
  readonly userPoolClientId: string;
  readonly identityPoolId: string;
  readonly storageBucketName: string;
  readonly legacyGraphqlEndpoint: string;
  readonly legacyRestApiId: string;
}

export interface DeploymentProfile {
  readonly gen1Environment?: string;
  readonly resourcePhase?: "pre-refactor" | "post-refactor";
  readonly frontendSource?: "gen1" | "gen2";
  readonly functionNameSuffix?: string;
  readonly appUrl?: string;
  readonly email?: EmailSettings;
  readonly storage?: Readonly<{
    namePrefix?: string;
    versioning?: boolean;
    uploadsPath?: boolean;
  }>;
  readonly backup?: Readonly<{
    keepGen1BackupActive?: boolean;
    selectionS3FullAccess?: boolean;
    enableImportedTablePitr?: boolean;
  }>;
  readonly migratedResources?: MigratedGen1Resources;
  readonly frontendResources?: FrontendResources;
}

export type DeploymentProfiles = Readonly<Record<string, DeploymentProfile>>;

type Environment = Readonly<Record<string, string | undefined>>;

export const deploymentProfilesEnvironmentKey: "AMPLIFY_DEPLOYMENT_PROFILES";

export function validateDeploymentProfile(
  branchName: string,
  profile: unknown,
): DeploymentProfile;

export function getDeploymentProfiles(environment?: Environment): DeploymentProfiles;

export function getDeploymentProfile(
  branchName: string | undefined,
  environment?: Environment,
): DeploymentProfile;

export function getAmplifyFrontendSource(
  environment: Pick<AmplifyMigrationEnvironment, "resourcePhase" | "frontendSource">,
): AmplifyMigrationEnvironment["frontendSource"];

export function getAmplifyMigrationEnvironment(
  branchName: string | undefined,
  environment?: Environment,
): AmplifyMigrationEnvironment;

export function isProductionParallelDeployment(
  branchName: string | undefined,
  environment?: Environment,
): boolean;

export function isProductionDeployment(branchName: string | undefined): boolean;
