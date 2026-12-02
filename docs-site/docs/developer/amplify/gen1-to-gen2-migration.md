---
sidebar_position: 8
title: Gen 1 からの移行
description: Amplify Gen 1 で運用中の環境を、デプロイプロファイルを使って Gen 2 へ移行する手順と、Gen 1 のサポート終了を説明します。
---

# Gen 1 からの移行

このページは、Amplify Gen 1 で運用中の環境を Gen 2 へ移行するための手順です。
新しく環境を作る場合は移行不要です。[セットアップとアクセス](./setup-and-access.md) を参照してください。

## Gen 1 のサポート終了

- バックエンド定義は Amplify Gen 2（`amplify/backend.ts`）だけです。Gen 1 CLI のプロジェクト定義（`amplify/backend/` や `amplify/cli.json` など）は含みません。
- 移行期間は設けません。Gen 1 で運用中の環境は、このページの手順で Gen 2 へ移行してから最新版へ更新してください。
- Gen 1 のまま運用を続ける場合は、Gen 2 対応より前のリリースを利用してください。今後の修正は Gen 2 にだけ反映します。
- AWS の Amplify Gen 1 CLI もメンテナンスモードで、2027 年 5 月 1 日にサポート終了予定です。

## 前提

- AWS 公式の [既存アプリの移行手順](https://docs.amplify.aws/react/start/migrate-to-gen2/migrate-existing-app/) と [機能対応表](https://docs.amplify.aws/react/start/migrate-to-gen2/feature-matrix/) を確認している
- 移行対象の Amplify App ID、Gen 1 の環境名、Hosting の Git ブランチ、リージョンを把握している
- DynamoDB の PITR やバックアップ、Cognito ユーザーの記録、S3 の復旧手段を用意している
- 移行作業中に Hosting の自動ビルドを停止できる

Gen 1 の環境名と Git ブランチ名は別物です。以降は、移行先の Git ブランチを `<branch>`、Gen 1 の環境名を `<gen1-env>` と表記します。

## 移行の流れ

このリポジトリは Gen 2 の定義を含むため、公式手順のコード生成（`amplify gen2-migration generate`）は使いません。
代わりに、環境ごとの値をデプロイプロファイルへ設定します。

| 段階 | プロファイル | 内容 |
| --- | --- | --- |
| 1. 評価・凍結 | 未設定 | Gen 1 の作業ディレクトリで `assess` と `lock` を実行する |
| 2. 並行デプロイ | `resourcePhase: "pre-refactor"`、`frontendSource: "gen1"` | Gen 2 をデプロイし、既存の DynamoDB テーブルを共有する。Cognito と S3 は新規に作られる |
| 3. 検証 | 同上 | Gen 2 の API と既存データの読み書きを確認する |
| 4. refactor | 同上 | Cognito / S3 などの既存リソースを Gen 2 の stack へ移管する |
| 5. 移管後の再デプロイ | `resourcePhase: "post-refactor"` | 移管済みリソースに合わせて Gen 2 を再デプロイする |
| 6. フロントの切り替え | `frontendSource: "gen2"` と `frontendResources` | 画面の接続先を Gen 2 の outputs へ切り替える |

### 1. Gen 1 の評価と凍結

既存の作業ツリーを上書きしないよう、Gen 1 専用の作業ディレクトリで実行します。

```bash
npx @aws-amplify/cli pull --appId <app-id> --envName <gen1-env>
npx @aws-amplify/cli status
npx @aws-amplify/cli gen2-migration assess
npx @aws-amplify/cli gen2-migration lock
```

`assess` の未対応項目は、移行前に対応方針を決めてください。
`lock` はインフラ変更を止める操作で、業務データの書き込みは止まりません。

### 2. 並行デプロイ

`<branch>` のプロファイルを `pre-refactor` で設定し、Hosting から Gen 2 をデプロイします。

- `migratedResources.modelNameToTableNameMapping` に全モデルの既存テーブル名を設定すると、Gen 2 は既存テーブルを共有します。
- 既存テーブルの PITR を維持する場合は、並行デプロイと移管後の両方のプロファイルに `backup.enableImportedTablePitr: true` を設定し、デプロイ後に全テーブルで `ENABLED` を確認します。手動で有効化するだけでは、Gen 2 のデプロイで無効に戻ることがあります。
- 取り込み済みテーブルの CloudFormation 更新は順番に実行し、DynamoDB の `TagResource` 呼び出しが集中するのを抑えます。この依存関係は当該スタック内だけの直列化であり、アカウント全体のレート制限を保証しないため、他のデプロイやタグ操作がある場合は失敗しない保証にはなりません。デプロイ後は stack events と全テーブルの PITR 状態を確認してください。
- この段階の書き込みは、既存の業務データへそのまま反映されます。
- Cognito と S3 は空のリソースが新規に作られます。この段階のログイン成功は、既存ユーザーの継続利用を保証しません。
- 画面は `frontendSource: "gen1"` のため、引き続き Gen 1 の設定を使います。

### 3. 検証

ログイン、打刻、勤怠編集、ワークフロー、管理 API、メール、ファイルアップロードを、影響を抑えたデータで確認します。

### 4. refactor

Gen 1 の作業ディレクトリで、Gen 2 のルート stack を指定して実行します。
対話確認では、移管元と移管先の stack、物理 ID が想定どおりかを照合してください。

```bash
npx @aws-amplify/cli gen2-migration refactor --to <gen2-root-stack>
```

### 5. 移管後の再デプロイ

プロファイルを `post-refactor` に変更し、Gen 2 を再デプロイします。
この再デプロイで、移管済みの Cognito / S3 と Gen 2 の定義が整合します。

### 6. フロントの切り替え

再デプロイ後の outputs が既存の Cognito / S3 と新しい API を指していることを確認し、
`frontendResources` と `frontendSource: "gen2"` を設定してフロントをビルドします。
設定生成時に、outputs とプロファイルの値が一致しない場合はビルドが止まります。

### 切り戻し

- refactor 前: 切り替えを中止し、Gen 1 の運用を続けます。共有テーブルへの書き込みは戻りません。
- refactor 後: 自動ビルドを止めたうえで `gen2-migration refactor --to <gen2-root-stack> --rollback` を実行し、プロファイルを `pre-refactor` に戻します。その後 `gen2-migration lock --rollback` で Gen 1 の運用へ戻します。

refactor を戻さずにロックだけ解除して Gen 1 を更新しないでください。

### Gen 1 リソースの廃止

`amplify env remove` や旧 stack の一括削除はしません。
旧 stack には移管済みリソースへの参照が残ることがあるため、公式の手順に沿って個別に確認してから廃止します。

## デプロイプロファイル

プロファイルは、Git ブランチ名をキーにしたオブジェクトです。次のどちらかで設定します。

- Hosting の環境変数 `AMPLIFY_DEPLOYMENT_PROFILES` に JSON で設定する（同名ブランチの定義を丸ごと置き換える）
- フォークしたリポジトリの `amplify/deployments/profiles.mjs` に定義する

実環境の ID を含むため、公開リポジトリへはコミットしないでください。
プロファイルのないブランチは、Gen 1 のリソースを使わない新規 Gen 2 環境として扱います。
`main` ブランチは、プロファイルとは別に本番として扱います（招待メールの本番文面、SES 送信設定、GraphQL の API キー無効化など）。

### 項目

| 項目 | 内容 |
| --- | --- |
| `gen1Environment` | Gen 1 の環境名。`resourcePhase` を設定する場合は必須 |
| `resourcePhase` | `pre-refactor` または `post-refactor`。新規 Gen 2 環境では設定しない |
| `frontendSource` | `gen1` または `gen2`。`gen2` は `post-refactor` でのみ指定できる |
| `functionNameSuffix` | Lambda 関数名の末尾に付ける文字列（英数字、`-`、`_` で 1〜16 文字）。Gen 1 の関数名との重複を避ける |
| `appUrl` | 招待メールに記載するアプリの HTTPS URL |
| `email` | SES の送信設定。`from`（表示名付き）、`fromAddress`、`sesIdentity`、`region` |
| `storage.namePrefix` | Gen 2 の Storage 名の接頭辞。既定は `cloudKintaiStorage` |
| `storage.versioning` | S3 のバージョニングを有効にする |
| `storage.uploadsPath` | `uploads/*` への認証ユーザーの書き込みを許可する |
| `backup.keepGen1BackupActive` | Gen 1 の Backup プランを動かしたまま、Gen 2 側は別名で作成し対象選択を作らない |
| `backup.selectionS3FullAccess` | Backup の対象選択ロールに `AmazonS3FullAccess` を付与する |
| `backup.enableImportedTablePitr` | `true` の場合、Gen 1 から共有する DynamoDB テーブルの任意時点復元（PITR）を Gen 2 のデプロイ設定で有効にする。既存テーブルの対応表が必須。省略または `false` の場合、Amplify の既定動作を変えない |
| `migratedResources` | Gen 1 から引き継ぐリソース。`post-refactor` では必須 |
| `frontendResources` | フロント切り替え時に outputs を検査する値。`post-refactor` でのみ指定できる |

`migratedResources` の内容:

| 項目 | 内容 |
| --- | --- |
| `modelNameToTableNameMapping` | モデル名と既存 DynamoDB テーブル名の対応 |
| `storageBucketName` | 既存 S3 バケット名 |
| `adminQueries.restApiId` / `rootResourceId` | 既存の AdminQueries REST API の ID とルートリソース ID |
| `backup.vaultName` | 既存の Backup Vault 名 |
| `backup.keyAdminUserName` | Backup 用 KMS キーの管理者にする IAM ユーザー名 |
| `backup.deploymentRoleName` | Backup 用 KMS キーを利用するデプロイロール名 |

`frontendResources` の内容は、`accountId`、`region`、既存の `userPoolId`、`userPoolClientId`、`identityPoolId`、`storageBucketName`、
旧 API の `legacyGraphqlEndpoint` と `legacyRestApiId` です。

### 設定例

値はすべて例です。実環境の値に置き換えてください。

```json
{
  "<branch>": {
    "gen1Environment": "<gen1-env>",
    "resourcePhase": "post-refactor",
    "frontendSource": "gen2",
    "functionNameSuffix": "-gen2",
    "appUrl": "https://kintai.example.com/",
    "email": {
      "from": "Cloud Kintai <no-reply@example.com>",
      "fromAddress": "no-reply@example.com",
      "sesIdentity": "example.com",
      "region": "ap-northeast-1"
    },
    "storage": { "versioning": true, "uploadsPath": true },
    "backup": { "enableImportedTablePitr": true },
    "migratedResources": {
      "modelNameToTableNameMapping": {
        "Staff": "Staff-<gen1-api-id>-<gen1-env>"
      },
      "storageBucketName": "<gen1-bucket-name>",
      "adminQueries": { "restApiId": "<rest-api-id>", "rootResourceId": "<root-resource-id>" },
      "backup": {
        "vaultName": "<backup-vault-name>",
        "keyAdminUserName": "<iam-user-name>",
        "deploymentRoleName": "<deployment-role-name>"
      }
    },
    "frontendResources": {
      "accountId": "<aws-account-id>",
      "region": "ap-northeast-1",
      "userPoolId": "<user-pool-id>",
      "userPoolClientId": "<user-pool-web-client-id>",
      "identityPoolId": "<identity-pool-id>",
      "storageBucketName": "<gen1-bucket-name>",
      "legacyGraphqlEndpoint": "https://<gen1-api-id>.appsync-api.ap-northeast-1.amazonaws.com/graphql",
      "legacyRestApiId": "<rest-api-id>"
    }
  }
}
```

`modelNameToTableNameMapping` には、`amplify/data/resource.ts` の全モデルを設定してください。
未知の項目や、段階と矛盾する設定は合成・ビルドの開始時にエラーになります。
プロファイルを変更したら、デプロイ前に対象ブランチのテンプレートを合成して差分を確認してください。

## 関連ページ

- [Amplify 変更フロー](./change-workflow.md)
- [Amplify セットアップとアクセス](./setup-and-access.md)
