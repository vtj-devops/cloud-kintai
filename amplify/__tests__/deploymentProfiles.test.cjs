const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const { App, CfnResource, Stack, aws_cognito: cognito } = require('aws-cdk-lib');
const { Template } = require('aws-cdk-lib/assertions');

const nativeBranch = 'fixture-native';
const migratedBranch = 'fixture-migrated';

function createMigratedProfile(overrides = {}) {
  return {
    gen1Environment: 'fixtureenv',
    resourcePhase: 'post-refactor',
    frontendSource: 'gen2',
    functionNameSuffix: '-gen2',
    appUrl: 'https://kintai.example.com/',
    email: {
      from: 'Cloud Kintai <no-reply@example.com>',
      fromAddress: 'no-reply@example.com',
      sesIdentity: 'example.com',
      region: 'ap-northeast-1',
    },
    storage: { namePrefix: 'fixtureStorage', versioning: true, uploadsPath: true },
    backup: { selectionS3FullAccess: true },
    migratedResources: {
      modelNameToTableNameMapping: { Staff: 'Staff-fixture-fixtureenv' },
      storageBucketName: 'fixture-gen1-bucket',
      adminQueries: { restApiId: 'fixturerest', rootResourceId: 'fixtureroot' },
      backup: {
        vaultName: 'fixture-vault',
        keyAdminUserName: 'fixture-key-admin',
        deploymentRoleName: 'fixture-deployment-role',
      },
    },
    frontendResources: {
      accountId: '111111111111',
      region: 'ap-northeast-1',
      userPoolId: 'ap-northeast-1_fixture',
      userPoolClientId: 'fixtureclient',
      identityPoolId: 'ap-northeast-1:fixture-identity',
      storageBucketName: 'fixture-gen1-bucket',
      legacyGraphqlEndpoint: 'https://legacy.appsync-api.ap-northeast-1.amazonaws.com/graphql',
      legacyRestApiId: 'fixturerest',
    },
    ...overrides,
  };
}

function createEnvironment(profiles) {
  return { AMPLIFY_DEPLOYMENT_PROFILES: JSON.stringify(profiles) };
}

function loadResource(relativePath, branch, environment = {}) {
  const { outputFiles } = buildSync({
    entryPoints: [path.resolve(__dirname, '..', relativePath)],
    bundle: true,
    packages: 'external',
    platform: 'node',
    format: 'cjs',
    write: false,
    define: { 'process.env.AWS_BRANCH': JSON.stringify(branch) },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputFiles[0].text, {
    module,
    exports: module.exports,
    process: { env: environment },
    require: (name) => name === '@aws-amplify/backend'
      ? {
        defineAuth: (config) => config,
        defineData: (config) => config,
        defineFunction: (config) => config,
        defineStorage: (config) => config,
      }
      : require(name),
  });
  return module.exports;
}

function createAllowMock() {
  const grant = (actions) => actions;
  return {
    authenticated: { to: grant },
    entity: () => ({ to: grant }),
  };
}

function createMockOutputs(branch, frontendResources) {
  const graphqlEndpoint = 'https://newapi.appsync-api.ap-northeast-1.amazonaws.com/graphql';
  const adminQueriesEndpoint = 'https://newrest.execute-api.ap-northeast-1.amazonaws.com/prod';
  return {
    version: '1.4',
    auth: {
      aws_region: 'ap-northeast-1',
      user_pool_id: frontendResources.userPoolId,
      user_pool_client_id: frontendResources.userPoolClientId,
      identity_pool_id: frontendResources.identityPoolId,
      unauthenticated_identities_enabled: false,
    },
    data: {
      aws_region: 'ap-northeast-1',
      url: graphqlEndpoint,
      default_authorization_type: 'AMAZON_COGNITO_USER_POOLS',
      authorization_types: [],
    },
    storage: {
      aws_region: 'ap-northeast-1',
      bucket_name: frontendResources.storageBucketName,
      buckets: [{ bucket_name: frontendResources.storageBucketName, aws_region: 'ap-northeast-1' }],
    },
    custom: {
      API: { AdminQueries: {
        endpoint: adminQueriesEndpoint, region: 'ap-northeast-1', apiName: 'AdminQueries',
      } },
      migration: {
        branch,
        accountId: frontendResources.accountId,
        region: 'ap-northeast-1',
        resourcePhase: 'post-refactor',
        graphqlEndpoint,
        adminQueriesEndpoint,
      },
    },
  };
}

test('プロファイル未登録のブランチの場合、Gen 1 に依存しない新規 Gen 2 として扱うこと', async () => {
  const { getAmplifyMigrationEnvironment, getDeploymentProfile } =
    await import('../../scripts/amplify-migration-environment.mjs');
  for (const environment of [{}, { AMPLIFY_DEPLOYMENT_PROFILES: '' }]) {
    const actual = getAmplifyMigrationEnvironment(nativeBranch, environment);
    assert.deepEqual(actual, { gen1Environment: null, resourcePhase: 'native', frontendSource: 'gen2' });
    assert.equal(Object.isFrozen(actual), true);
    assert.deepEqual(getDeploymentProfile(nativeBranch, environment), {});
  }
  for (const branch of ['__proto__', 'constructor', 'toString']) {
    assert.deepEqual(getDeploymentProfile(branch, {}), {});
  }
});

test('環境変数でプロファイルを指定した場合、対象ブランチだけ移行設定を適用すること', async () => {
  const { getAmplifyMigrationEnvironment, getDeploymentProfile } =
    await import('../../scripts/amplify-migration-environment.mjs');
  const environment = createEnvironment({ [migratedBranch]: createMigratedProfile() });
  assert.deepEqual(getAmplifyMigrationEnvironment(migratedBranch, environment), {
    gen1Environment: 'fixtureenv', resourcePhase: 'post-refactor', frontendSource: 'gen2',
  });
  const profile = getDeploymentProfile(migratedBranch, environment);
  assert.equal(profile.frontendResources.userPoolId, 'ap-northeast-1_fixture');
  assert.equal(Object.isFrozen(profile), true);
  assert.equal(getAmplifyMigrationEnvironment(nativeBranch, environment).resourcePhase, 'native');
});

for (const [label, profile, message] of [
  ['未知の項目', { unknown: true }, /unknown field: unknown/],
  ['移管段階のない Gen 1 環境名', { gen1Environment: 'fixtureenv' }, /must set resourcePhase/],
  ['Gen 1 環境のない Gen 1 フロント', { frontendSource: 'gen1' }, /must use the Gen 2 frontend/],
  ['Gen 1 環境名のない移管段階',
    { resourcePhase: 'pre-refactor', frontendSource: 'gen1' }, /gen1Environment is required/],
  ['refactor 前の Gen 2 フロント',
    { gen1Environment: 'fixtureenv', resourcePhase: 'pre-refactor', frontendSource: 'gen2' },
    /completed refactor/],
  ['移管済みリソースのない refactor 後',
    { gen1Environment: 'fixtureenv', resourcePhase: 'post-refactor', frontendSource: 'gen2' },
    /requires migratedResources/],
  ['refactor 前のフロント接続先検証', {
    gen1Environment: 'fixtureenv', resourcePhase: 'pre-refactor', frontendSource: 'gen1',
    frontendResources: createMigratedProfile().frontendResources,
  }, /requires the post-refactor phase/],
  ['HTTP のアプリ URL', { appUrl: 'http://kintai.example.com/' }, /HTTPS URL/],
  ['不正な関数名サフィックス', { functionNameSuffix: 'bad suffix' }, /functionNameSuffix/],
  ['真偽値でないバージョニング', { storage: { versioning: 'yes' } }, /must be a boolean/],
  ['真偽値でない PITR 設定', { backup: { enableImportedTablePitr: 'true' } }, /must be a boolean/],
  ['既存表の対応なしで PITR を有効化する設定', { backup: { enableImportedTablePitr: true } },
    /enableImportedTablePitr requires migratedResources/],
  ['不足したメール設定', { email: { from: 'no-reply@example.com' } }, /must be a non-empty string/],
  ['空のテーブル対応表', createMigratedProfile({
    migratedResources: { ...createMigratedProfile().migratedResources, modelNameToTableNameMapping: {} },
  }), /modelNameToTableNameMapping/],
]) {
  test(`プロファイルに${label}がある場合、読み込みを拒否すること`, async () => {
    const { getDeploymentProfiles } = await import('../../scripts/amplify-migration-environment.mjs');
    assert.throws(() => getDeploymentProfiles(createEnvironment({ [migratedBranch]: profile })), message);
  });
}

for (const [label, value, message] of [
  ['JSON でない値', 'not-json', /must be JSON keyed by branch name/],
  ['配列', '[]', /must be JSON keyed by branch name/],
  ['前後に空白のあるブランチ名', JSON.stringify({ ' main': {} }), /AWS_BRANCH must be/],
]) {
  test(`プロファイル環境変数が${label}の場合、読み込みを拒否すること`, async () => {
    const { getDeploymentProfiles } = await import('../../scripts/amplify-migration-environment.mjs');
    assert.throws(() => getDeploymentProfiles({ AMPLIFY_DEPLOYMENT_PROFILES: value }), message);
  });
}

for (const [label, phase, enableImportedTablePitr, expected] of [
  ['移管前に有効', 'pre-refactor', true, true],
  ['移管後に有効', 'post-refactor', true, true],
  ['未指定', 'post-refactor', undefined, false],
  ['false', 'post-refactor', false, false],
]) {
  test(`既存表の PITR 設定が ${label} の場合、明示的に有効化したときだけ取り込み済みテーブルの定義に反映すること`, () => {
    const profile = createMigratedProfile({
      resourcePhase: phase,
      ...(phase === 'pre-refactor' ? { frontendSource: 'gen1', frontendResources: undefined } : {}),
      backup: { enableImportedTablePitr },
    });
    const environment = createEnvironment({ [migratedBranch]: profile });
    const { applyEscapeHatches } = loadResource('data/resource.ts', migratedBranch, environment);
    const stack = new Stack(new App(), 'Data');
    const properties = {
      pointInTimeRecoverySpecification: { 'Fn::If': ['UseDefault', { PointInTimeRecoveryEnabled: true }, { Ref: 'AWS::NoValue' }] },
    };
    new CfnResource(stack, 'Imported', { type: 'Custom::ImportedAmplifyDynamoDBTable', properties });
    new CfnResource(stack, 'New', { type: 'Custom::AmplifyDynamoDBTable', properties });
    applyEscapeHatches({
      data: { stack, resources: { cfnResources: { cfnGraphqlApi: {} } } },
      auth: { stack, resources: { userPool: { userPoolId: 'fixture-pool' } } },
    });
    const template = Template.fromStack(stack);
    const [imported] = Object.values(template.findResources('Custom::ImportedAmplifyDynamoDBTable'));
    const [native] = Object.values(template.findResources('Custom::AmplifyDynamoDBTable'));
    assert.deepEqual(imported.Properties.pointInTimeRecoverySpecification,
      expected ? { pointInTimeRecoveryEnabled: true } : properties.pointInTimeRecoverySpecification);
    assert.deepEqual(native.Properties, properties);
    assert.equal(imported.DeletionPolicy, 'Retain');
    assert.equal(imported.UpdateReplacePolicy, 'Retain');
  });
}

test('取り込み済みテーブルの更新を決定的な順序で直列化すること', () => {
  const environment = createEnvironment({
    [migratedBranch]: createMigratedProfile({ backup: { enableImportedTablePitr: true } }),
  });
  const { applyEscapeHatches } = loadResource('data/resource.ts', migratedBranch, environment);
  const stack = new Stack(new App(), 'Data');
  const importedResources = ['ImportedC', 'ImportedA', 'ImportedB'].map((id) =>
    new CfnResource(stack, id, { type: 'Custom::ImportedAmplifyDynamoDBTable' }));
  const newTable = new CfnResource(stack, 'New', { type: 'Custom::AmplifyDynamoDBTable' });

  applyEscapeHatches({
    data: { stack, resources: { cfnResources: { cfnGraphqlApi: {} } } },
    auth: { stack, resources: { userPool: { userPoolId: 'fixture-pool' } } },
  });

  const resources = Template.fromStack(stack).toJSON().Resources;
  const logicalIds = importedResources
    .sort((left, right) => left.node.path.localeCompare(right.node.path))
    .map((resource) => stack.getLogicalId(resource));
  assert.deepEqual(resources[logicalIds[0]].DependsOn, undefined);
  assert.deepEqual(resources[logicalIds[1]].DependsOn, [logicalIds[0]]);
  assert.deepEqual(resources[logicalIds[2]].DependsOn, [logicalIds[1]]);
  assert.equal(resources[stack.getLogicalId(newTable)].DependsOn, undefined);
});

test('移行済みプロファイルのフロント設定の場合、既存認証・S3 と新 API の組み合わせだけを許可すること', async () => {
  const { createGen2FrontendConfig } = await import('../../scripts/gen2-validation-config.mjs');
  const profile = createMigratedProfile();
  const environment = createEnvironment({ [migratedBranch]: profile });
  const options = { branch: migratedBranch, region: 'ap-northeast-1', environment };
  const outputs = createMockOutputs(migratedBranch, profile.frontendResources);
  assert.equal(createGen2FrontendConfig(outputs, options).Auth.Cognito.userPoolId,
    profile.frontendResources.userPoolId);

  const otherBranch = createMockOutputs('other-branch', profile.frontendResources);
  assert.throws(() => createGen2FrontendConfig(otherBranch, options), /post-refactor deployment/);
  const newUserPool = createMockOutputs(migratedBranch, profile.frontendResources);
  newUserPool.auth.user_pool_id = 'ap-northeast-1_new';
  assert.throws(() => createGen2FrontendConfig(newUserPool, options), /existing User Pool/);
  const legacyRest = createMockOutputs(migratedBranch, profile.frontendResources);
  legacyRest.custom.API.AdminQueries.endpoint =
    'https://fixturerest.execute-api.ap-northeast-1.amazonaws.com/prod';
  legacyRest.custom.migration.adminQueriesEndpoint = legacyRest.custom.API.AdminQueries.endpoint;
  assert.throws(() => createGen2FrontendConfig(legacyRest, options), /new APIs/);

  const native = createMockOutputs(nativeBranch, profile.frontendResources);
  delete native.custom.migration;
  native.auth.user_pool_id = 'ap-northeast-1_new';
  assert.equal(createGen2FrontendConfig(native, { branch: nativeBranch, region: 'ap-northeast-1' })
    .Auth.Cognito.userPoolId, 'ap-northeast-1_new');
});

test('新規 Gen 2 のリソース定義の場合、移行元 ID やメール設定を含めないこと', () => {
  const { getFunctionName } = loadResource('function/functionNames.ts', nativeBranch);
  assert.equal(getFunctionName('garakuSendMail', nativeBranch), `garakuSendMail-${nativeBranch}`);

  const { storage, postRefactor } = loadResource('storage/resource.ts', nativeBranch);
  assert.equal(storage.name, `cloudKintaiStorage-${nativeBranch}`);
  assert.deepEqual(Object.keys(storage.access(createAllowMock())),
    ['public/*', 'protected/{entity_id}/*', 'private/{entity_id}/*']);
  assert.throws(() => postRefactor({}), /not verified/);

  const { garakuSendMail } = loadResource('function/garakuSendMail/resource.ts', nativeBranch);
  assert.equal(garakuSendMail.name, `garakuSendMail-${nativeBranch}`);
  assert.equal(garakuSendMail.environment.EMAIL_FROM, '');
});

test('移行済みプロファイルのリソース定義の場合、プロファイルの名前と保存先を使うこと', () => {
  const environment = createEnvironment({ [migratedBranch]: createMigratedProfile() });
  const { getFunctionName } = loadResource('function/functionNames.ts', migratedBranch, environment);
  assert.equal(getFunctionName('garakuSendMail', migratedBranch), `garakuSendMail-${migratedBranch}-gen2`);

  const { storage } = loadResource('storage/resource.ts', migratedBranch, environment);
  assert.equal(storage.name, `fixtureStorage-${migratedBranch}`);
  assert.ok(Object.hasOwn(storage.access(createAllowMock()), 'uploads/*'));

  const { garakuSendMail } = loadResource('function/garakuSendMail/resource.ts', migratedBranch, environment);
  assert.equal(garakuSendMail.environment.EMAIL_FROM, 'Cloud Kintai <no-reply@example.com>');

  const { data } = loadResource('data/resource.ts', migratedBranch, environment);
  assert.ok(data.migratedAmplifyGen1DynamoDbTableMappings.some((mapping) =>
    mapping.branchName === migratedBranch &&
    mapping.modelNameToTableNameMapping.Staff === 'Staff-fixture-fixtureenv'));
});

test('main の移行済みプロファイルの場合、招待メールにアプリ URL と SES 送信元を設定すること', () => {
  function applyAuth(profile) {
    const { applyEscapeHatches } =
      loadResource('auth/resource.ts', 'main', createEnvironment({ main: profile }));
    const stack = new Stack(new App(), 'Auth');
    const userPool = new cognito.UserPool(stack, 'UserPool');
    const cfnUserPool = userPool.node.defaultChild;
    const cfnIdentityPool = new cognito.CfnIdentityPool(stack, 'IdentityPool', {
      allowUnauthenticatedIdentities: true,
    });
    applyEscapeHatches({ auth: {
      stack,
      resources: { userPool, cfnResources: { cfnUserPool, cfnIdentityPool } },
    } });
    return cfnUserPool;
  }
  const withUrl = applyAuth(createMigratedProfile());
  assert.equal(withUrl.emailConfiguration.from, 'Cloud Kintai <no-reply@example.com>');
  assert.match(withUrl.adminCreateUserConfig.inviteMessageTemplate.emailMessage,
    /^クラウド勤怠に招待されました。<br><br>\nhttps:\/\/kintai\.example\.com\/<br><br>\n上記のURLにアクセスし、以下のユーザーID/);

  const withoutUrl = applyAuth(createMigratedProfile({ appUrl: undefined, email: undefined }));
  assert.equal(withoutUrl.emailConfiguration, undefined);
  assert.match(withoutUrl.adminCreateUserConfig.inviteMessageTemplate.emailMessage,
    /^クラウド勤怠に招待されました。<br><br>\n以下のユーザーID/);
});

for (const [branch, profiles, expected] of [
  [nativeBranch, {}, { tag: nativeBranch, keyAdmin: false, s3FullAccess: false }],
  [migratedBranch, { [migratedBranch]: createMigratedProfile() },
    { tag: 'fixtureenv', keyAdmin: true, s3FullAccess: true }],
]) {
  test(`${branch} の Backup の場合、対象環境のタグと移行元の管理者だけを参照すること`, () => {
    const { defineCustomResource1b080f88 } =
      loadResource('custom/customResource1b080f88/resource.ts', branch, createEnvironment(profiles));
    const stack = new Stack(new App(), 'Backup');
    defineCustomResource1b080f88({ createStack: () => stack });
    const template = Template.fromStack(stack);
    const serialized = JSON.stringify(template.toJSON());
    const [selection] = Object.values(template.findResources('AWS::Backup::BackupSelection'));
    assert.deepEqual(selection.Properties.BackupSelection.ListOfTags, [{
      ConditionKey: 'user:Stack', ConditionType: 'STRINGEQUALS', ConditionValue: expected.tag,
    }]);
    assert.equal(serialized.includes('fixture-key-admin'), expected.keyAdmin);
    assert.equal(serialized.includes('AmazonS3FullAccess'), expected.s3FullAccess);
    template.hasResourceProperties('AWS::KMS::Alias', { AliasName: `alias/amplify-appsync-${branch}-key` });
  });
}

for (const [branch, profiles, expected] of [
  [nativeBranch, {}, { postRefactor: 0, dataTag: [nativeBranch], output: undefined }],
  [migratedBranch, { [migratedBranch]: createMigratedProfile() },
    { postRefactor: 1, dataTag: [], output: migratedBranch }],
]) {
  test(`${branch} のバックエンド定義の場合、移管後処理・Backup タグ・移行 outputs を切り替えること`, (t) => {
    const environment = createEnvironment(profiles);
    const addOutput = t.mock.fn();
    const dataStack = {};
    const backend = {
      stack: { account: '111111111111', region: 'ap-northeast-1' },
      data: {
        stack: dataStack,
        resources: { cfnResources: { cfnGraphqlApi: { attrGraphQlUrl: 'https://test.example/graphql' } } },
      },
      addOutput,
    };
    const customPostRefactor = t.mock.fn();
    const storagePostRefactor = t.mock.fn();
    const tags = [];
    const applyEscapeHatches = t.mock.fn();
    const resources = {
      './api/AdminQueries/resource': {
        defineAdminQueriesApi: () => ({ url: 'https://test.example/prod/' }),
      },
      './data/resource': { data: {}, applyEscapeHatches },
      './auth/resource': { auth: {}, applyEscapeHatches },
      './custom/customResource1b080f88/resource': {
        defineCustomResource1b080f88: () => ({ postRefactor: customPostRefactor }),
      },
      './function/AdminQueriesf7a7d2e5/resource': { AdminQueriesf7a7d2e5: {}, applyEscapeHatches },
      './function/garakuSendMail/resource': { garakuSendMail: {}, applyEscapeHatches },
      './storage/resource': { storage: {}, applyEscapeHatches, postRefactor: storagePostRefactor },
      '@aws-amplify/backend': { defineBackend: () => backend },
      'aws-cdk-lib': { Tags: { of: (scope) => ({ add: (key, value) => tags.push([scope, key, value]) }) } },
      '../scripts/amplify-migration-environment.mjs':
        loadResource('../scripts/amplify-migration-environment.mjs', branch, environment),
    };
    const { outputFiles } = buildSync({
      entryPoints: [path.resolve(__dirname, '../backend.ts')],
      bundle: false,
      platform: 'node',
      format: 'cjs',
      write: false,
      define: { 'process.env.AWS_BRANCH': JSON.stringify(branch) },
    });
    const module = { exports: {} };
    vm.runInNewContext(outputFiles[0].text, {
      module,
      exports: module.exports,
      process: { env: environment },
      require(name) {
        if (!(name in resources)) throw new Error(`Unexpected dependency: ${name}`);
        return resources[name];
      },
    });
    assert.equal(customPostRefactor.mock.callCount(), expected.postRefactor);
    assert.equal(storagePostRefactor.mock.callCount(), expected.postRefactor);
    assert.deepEqual(tags.filter(([scope]) => scope === dataStack).map(([, key, value]) => {
      assert.equal(key, 'user:Stack');
      return value;
    }), expected.dataTag);
    assert.equal(addOutput.mock.calls[0]?.arguments[0].custom.migration.branch, expected.output);
  });
}
