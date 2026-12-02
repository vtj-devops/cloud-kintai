import { defineData } from '@aws-amplify/backend';
import { CfnResource } from 'aws-cdk-lib';
import { getDeploymentProfile, isProductionDeployment } from '../../scripts/amplify-migration-environment.mjs';
import type { Backend } from '../backend';
import { getFunctionName } from '../function/functionNames';
import { getMigratedGen1TableMappings } from '../migrationResources';

const branchName = process.env.AWS_BRANCH ?? 'sandbox';
const mailFunctionName = getFunctionName('garakuSendMail', branchName);
const isProduction = isProductionDeployment(branchName);
const migratedTableMappings = getMigratedGen1TableMappings();
const globalAuthRule = isProduction ? '' : `# This "input" configures a global authorization rule to enable public access to
# all models in this schema. Learn more about authorization rules here: https://docs.amplify.aws/cli/graphql/authorization-rules
input AMPLIFY {
  globalAuthRule: AuthRule = { allow: public }
} # FOR TESTING ONLY!`;
const configReadRule = isProduction
  ? ' @auth(rules: [{ allow: private, provider: userPools, operations: [read] }])'
  : '';
const configAuthRule = isProduction
  ? ' @auth(rules: [{ allow: private, provider: userPools, operations: [read] }, { allow: groups, groups: ["Admin"], provider: userPools, operations: [create, update, delete] }])'
  : '';
const schema = `${globalAuthRule}
type Staff @model @auth(rules: [{ allow: private }]) {
  id: ID!
  cognitoUserId: String!
    @index(
      name: "byCognitoUserId"
      sortKeyFields: ["id"]
      queryField: "staffByCognitoUserId"
    )
  familyName: String
  givenName: String
  mailAddress: String!
  role: String!
  enabled: Boolean!
  status: String!
  owner: Boolean
  usageStartDate: String
  notifications: Notification
  externalLinks: [StaffExternalLink]
  sortKey: String
  workType: String
  developer: Boolean
  approverSetting: ApproverSettingMode
  approverSingle: String
  approverMultiple: [String]
  approverMultipleMode: ApproverMultipleMode
  shiftGroup: String
  attendanceManagementEnabled: Boolean
  version: Int
}

enum ApproverSettingMode {
  ADMINS
  SINGLE
  MULTIPLE
}

enum ApproverMultipleMode {
  ANY
  ORDER
}

type Notification {
  workStart: Boolean
  workEnd: Boolean
}

type StaffExternalLink {
  label: String!
  url: String!
  enabled: Boolean!
  icon: String!
}

type HolidayCalendar @model @auth(rules: [{ allow: private }]) {
  id: ID!
  holidayDate: String!
  name: String!
  version: Int
}

type CompanyHolidayCalendar @model @auth(rules: [{ allow: private }]) {
  id: ID!
  holidayDate: String!
  name: String!
  version: Int
}

type EventCalendar @model @auth(rules: [{ allow: private }]) {
  id: ID!
  eventDate: String!
  name: String!
  description: String
  version: Int
}

type CloseDate @model @auth(rules: [{ allow: private }]) {
  id: ID!
  closeDate: String!
  startDate: String!
  endDate: String!
  version: Int
}

type SystemComment {
  comment: String!
  confirmed: Boolean!
  createdAt: String!
}

type Attendance @model @auth(rules: [{ allow: private }]) {
  id: ID!
  staffId: String!
    @index(
      name: "byStaffId"
      sortKeyFields: ["workDate"]
      queryField: "attendancesByStaffId"
    )
  # 重複防止用の論理キー（staffId#workDate）
  staffWorkDateKey: String
    @index(name: "byStaffWorkDate", queryField: "attendancesByStaffWorkDate")
  workDate: String!
  startTime: String
  endTime: String
  goDirectlyFlag: Boolean
  returnDirectlyFlag: Boolean
  absentFlag: Boolean
  rests: [Rest]
  hourlyPaidHolidayTimes: [HourlyPaidHolidayTime]
  remarks: String
  paidHolidayFlag: Boolean
  specialHolidayFlag: Boolean
  isDeemedHoliday: Boolean
  hourlyPaidHolidayHours: Int
  substituteHolidayDate: String
  histories: [AttendanceHistory]
  changeRequests: [AttendanceChangeRequest]
  systemComments: [SystemComment]
  revision: Int
}

enum AttendanceStatisticsStatus {
  IDLE
  RUNNING
  SUCCEEDED
  FAILED
}

type AttendanceStatisticsMonthlySummary {
  month: Int!
  rangeStart: String!
  rangeEnd: String!
  workHours: Float!
  paidDays: Int!
  specialHolidayDays: Int!
  absentDays: Int!
  workDays: Int!
  isFallback: Boolean!
}

type AttendanceStatisticsSnapshot @model @auth(rules: [{ allow: private }]) {
  id: ID!
  staffId: String!
    @index(
      name: "byStaffIdYear"
      sortKeyFields: ["year"]
      queryField: "attendanceStatisticsByStaffIdYear"
    )
  year: Int!
  status: AttendanceStatisticsStatus!
  progressPercent: Float
  currentStepLabel: String
  rangeStart: String
  rangeEnd: String
  monthlySummaries: [AttendanceStatisticsMonthlySummary!]
  totalWorkHours: Float
  totalPaidDays: Int
  totalSpecialHolidayDays: Int
  totalAbsentDays: Int
  totalWorkDays: Int
  startedAt: String
  completedAt: String
  lastAggregatedAt: String
  errorMessage: String
}

type Document @model @auth(rules: [{ allow: private }]) {
  id: ID!
  title: String!
  content: String!
  tag: [String]
  targetRole: [String]
  revision: Int
}

type CheckForUpdate @model${configReadRule} {
  id: ID!
  deployUuid: String!
  version: Int
}

type Rest {
  startTime: String
  endTime: String
}

type AttendanceHistory {
  staffId: String!
  workDate: String!
  startTime: String
  endTime: String
  goDirectlyFlag: Boolean
  absentFlag: Boolean
  returnDirectlyFlag: Boolean
  rests: [Rest]
  hourlyPaidHolidayTimes: [HourlyPaidHolidayTime]
  remarks: String
  paidHolidayFlag: Boolean
  specialHolidayFlag: Boolean
  hourlyPaidHolidayHours: Int
  substituteHolidayFlag: Boolean
  substituteHolidayDate: String
  createdAt: String!
}

type AttendanceChangeRequest {
  startTime: String
  endTime: String
  goDirectlyFlag: Boolean
  absentFlag: Boolean
  returnDirectlyFlag: Boolean
  rests: [Rest]
  hourlyPaidHolidayTimes: [HourlyPaidHolidayTime]
  remarks: String
  paidHolidayFlag: Boolean
  specialHolidayFlag: Boolean
  hourlyPaidHolidayHours: Int
  substituteHolidayFlag: Boolean
  substituteHolidayDate: String
  completed: Boolean
  comment: String
  staffComment: String
}

input UpsertAttendanceByStaffAndDateInput {
  staffId: String!
  workDate: String!
  occurredAt: String!
  action: String!
  idempotencyKey: String!
  startTime: String
  endTime: String
  goDirectlyFlag: Boolean
  returnDirectlyFlag: Boolean
  absentFlag: Boolean
  rests: [UpsertRestInput]
  hourlyPaidHolidayTimes: [UpsertHourlyPaidHolidayTimeInput]
  remarks: String
  paidHolidayFlag: Boolean
  specialHolidayFlag: Boolean
  isDeemedHoliday: Boolean
  hourlyPaidHolidayHours: Int
  substituteHolidayDate: String
}

input UpsertRestInput {
  startTime: String
  endTime: String
}

input UpsertHourlyPaidHolidayTimeInput {
  startTime: String
  endTime: String
}

type Mutation {
  upsertAttendanceByStaffAndDate(
    input: UpsertAttendanceByStaffAndDateInput!
  ): Attendance @auth(rules: [{ allow: private }])
}

type Link {
  label: String!
  url: String!
  enabled: Boolean!
  icon: String
}

type Reason {
  reason: String!
  enabled: Boolean!
}

type QuickInputTime {
  time: String!
  enabled: Boolean!
}

type ShiftGroup {
  label: String!
  description: String
  min: Int
  max: Int
  fixed: Int
}

enum ShiftRequestStatus {
  WORK
  FIXED_OFF
  REQUESTED_OFF
  AUTO
}

type ShiftRequestDayPreference {
  date: String!
  status: ShiftRequestStatus!
  isLocked: Boolean
}

type ShiftRequestSummary {
  workDays: Int
  fixedOffDays: Int
  requestedOffDays: Int
}

type ShiftRequestHistory {
  version: Int!
  note: String
  entries: [ShiftRequestDayPreference]
  summary: ShiftRequestSummary
  submittedAt: String
  updatedAt: String
  recordedAt: String!
  recordedByStaffId: String
  changeReason: String
}

type ShiftRequestComment {
  id: ID!
  cellKey: String!
  staffId: String!
  authorName: String
  body: String!
  createdAt: String!
}

type ShiftRequest @model @auth(rules: [{ allow: private }]) {
  id: ID!
  staffId: String!
    @index(
      name: "shiftRequestsByStaffId"
      sortKeyFields: ["targetMonth"]
      queryField: "shiftRequestsByStaffId"
    )
  targetMonth: String!
  note: String
  entries: [ShiftRequestDayPreference]
  summary: ShiftRequestSummary
  submittedAt: String
  updatedAt: String
  # 共同編集用フィールド
  updatedBy: String # 最終更新者のユーザーID
  version: Int # 楽観的ロック用バージョン番号
  # 変更履歴（最新が先頭になるようクライアントで整列）
  histories: [ShiftRequestHistory]
  # セルコメント（共同編集時のセル単位コメント）
  comments: [ShiftRequestComment]
}

type ShiftEditLock @model @auth(rules: [{ allow: private }]) {
  id: ID!
  targetMonth: String!
  staffId: String!
  date: String!
  holderUserId: String!
  holderUserName: String!
  acquiredAt: AWSDateTime!
  expiresAt: AWSDateTime!
  version: Int!
}

type ShiftPlanMonthSetting {
  month: Int!
  editStart: String
  editEnd: String
  enabled: Boolean
  dailyCapacities: [Int]
}

type ShiftPlanYear @model @auth(rules: [{ allow: private }]) {
  id: ID!
  targetYear: Int!
    @index(
      name: "shiftPlanYearByTargetYear"
      sortKeyFields: ["id"]
      queryField: "shiftPlanYearByTargetYear"
    )
  plans: [ShiftPlanMonthSetting]
  notes: String
  createdBy: String
  updatedBy: String
  version: Int
}

type WorkflowCategoryOrderItem {
  category: WorkflowCategory!
  label: String!
  displayOrder: Int!
  enabled: Boolean!
}

input WorkflowCategoryOrderItemInput {
  category: WorkflowCategory!
  label: String!
  displayOrder: Int!
  enabled: Boolean!
}

type WorkflowCategoryOrder {
  categories: [WorkflowCategoryOrderItem!]!
}

input WorkflowCategoryOrderInput {
  categories: [WorkflowCategoryOrderItemInput!]!
}

type AppConfig @model${configAuthRule} {
  id: ID!
  name: String!
  workStartTime: String
  workEndTime: String
  lunchRestStartTime: String
  lunchRestEndTime: String
  standardWorkHours: Float
  amHolidayStartTime: String
  amHolidayEndTime: String
  pmHolidayStartTime: String
  pmHolidayEndTime: String
  specialHolidayEnabled: Boolean
  amPmHolidayEnabled: Boolean
  officeMode: Boolean
  attendanceStatisticsEnabled: Boolean
  workflowNotificationEnabled: Boolean
  timeRecorderAnnouncementEnabled: Boolean
  timeRecorderAnnouncementMessage: String
  absentEnabled: Boolean
  hourlyPaidHolidayEnabled: Boolean
  links: [Link]
  reasons: [Reason]
  quickInputStartTimes: [QuickInputTime]
  quickInputEndTimes: [QuickInputTime]
  themeColor: String
  shiftGroups: [ShiftGroup]
  workflowCategoryOrder: WorkflowCategoryOrder
  overTimeCheckEnabled: Boolean
  shiftCollaborativeEnabled: Boolean
  shiftDefaultMode: String
  version: Int
}

type EmailResult {
  statusCode: Int
  body: String
}

input EmailData {
  to: [String]
  subject: String!
  body: String!
}

type Query {
  sendMail(data: EmailData!): EmailResult
    @function(name: "${mailFunctionName}")
    @auth(rules: [{ allow: private, provider: userPools }])
}

type HourlyPaidHolidayTime {
  startTime: String!
  endTime: String!
}

enum WorkflowCategory {
  PAID_LEAVE
  ABSENCE
  OVERTIME
  CLOCK_CORRECTION
  CUSTOM
  COMPENSATORY_LEAVE
}

enum WorkflowStatus {
  DRAFT
  SUBMITTED
  PENDING
  APPROVED
  REJECTED
  CANCELLED
}

type OverTimeWorkflow {
  date: String!
  startTime: String!
  endTime: String!
  reason: String!
}

type WorkflowComment {
  id: ID!
  staffId: String!
  text: String!
  createdAt: String!
}

enum ApprovalStatus {
  PENDING
  APPROVED
  REJECTED
  SKIPPED
}

type ApprovalStep {
  id: ID!
  approverStaffId: String!
  decisionStatus: ApprovalStatus!
  approverComment: String
  decisionTimestamp: String
  stepOrder: Int
}

type Workflow @model @auth(rules: [{ allow: private }]) {
  id: ID!
  approvedStaffIds: [String]
  rejectedStaffIds: [String]
  finalDecisionTimestamp: String
  category: WorkflowCategory
  customWorkflowTitle: String
  customWorkflowContent: String
  staffId: String! @index(name: "byStaffId", queryField: "workflowsByStaffId")
  status: WorkflowStatus!
  assignedApproverStaffIds: [String]
  approvalSteps: [ApprovalStep]
  nextApprovalStepIndex: Int
  submitterApproverSetting: ApproverSettingMode
  submitterApproverId: String
  submitterApproverIds: [String]
  submitterApproverMultipleMode: ApproverMultipleMode
  overTimeDetails: OverTimeWorkflow
  comments: [WorkflowComment]
  version: Int
}

type WorkflowTemplate @model @auth(rules: [{ allow: private }]) {
  id: ID!
  name: String!
  title: String!
  content: String!
  organizationId: String!
    @index(
      name: "workflowTemplatesByOrganizationId"
      queryField: "workflowTemplatesByOrganizationId"
    )
  version: Int
}

enum WorkflowNotificationEventType {
  WORKFLOW_COMMENT
}

type WorkflowNotificationEvent @model @auth(rules: [{ allow: private }]) {
  id: ID!
  recipientStaffId: String!
    @index(
      name: "workflowNotificationEventsByRecipient"
      sortKeyFields: ["eventAt"]
      queryField: "workflowNotificationEventsByRecipient"
    )
  actorStaffId: String!
  workflowId: ID!
    @index(
      name: "workflowNotificationEventsByWorkflow"
      sortKeyFields: ["eventAt"]
      queryField: "workflowNotificationEventsByWorkflow"
    )
  eventType: WorkflowNotificationEventType!
  commentId: ID
  title: String!
  body: String!
  isRead: Boolean!
  readAt: String
  eventAt: String!
  version: Int
}

type OperationLog @model @auth(rules: [{ allow: private }]) {
  id: ID!
  staffId: String
    @index(
      name: "byStaffId"
      sortKeyFields: ["timestamp"]
      queryField: "operationLogsByStaffId"
    )
  resourceKey: String!
    @index(
      name: "byResourceKey"
      sortKeyFields: ["timestamp"]
      queryField: "operationLogsByResourceKey"
    )
  targetStaffId: String
  # 行った操作の種類（例: "LOGIN", "ATTENDANCE_UPDATE"）
  action: String!
  # 対象リソースの種類（例: "Attendance", "Workflow", "AppConfig"）
  resource: String
  # 対象リソースの ID（あれば）
  resourceId: String
  summary: String
  # ISO 8601 形式のタイムスタンプ
  timestamp: String!
  before: AWSJSON
  after: AWSJSON
  diff: AWSJSON
  # 操作の詳細（JSON）
  details: AWSJSON
  # オプション: 発生元 IP
  ipAddress: String
  # オプション: ユーザーエージェント
  userAgent: String
  # 任意の追加メタデータ（JSON）
  metadata: AWSJSON
  # クライアントのタイムゾーン（例: Asia/Tokyo）
  clientTimezone: String
  # クライアントで観測した発生時刻（ISO 8601）
  occurredAt: String
  # 業務日換算後の勤務日（YYYY-MM-DD）
  resolvedWorkDate: String
  # クライアント側で生成した冪等キー
  idempotencyKey: String
  # クライアントアプリのバージョン
  appVersion: String
  # 重大度レベル（例: INFO, WARN, ERROR）
  severity: String
  logFormatVersion: Int!
  version: Int
}

type AuditLog @model @auth(rules: [{ allow: groups, groups: ["Admin"] }]) {
  id: ID!
  resourceType: String!
  resourceId: String!
  action: String!
  actorId: ID!
  actorRole: String
  requestId: String!
  ip: String
  userAgent: String
  before: AWSJSON
  after: AWSJSON
  diff: AWSJSON
  createdAt: AWSDateTime!
  ttl: AWSTimestamp
  reason: String
  version: Int
}

enum DailyReportStatus {
  DRAFT
  SUBMITTED
  APPROVED
}

enum DailyReportReactionType {
  CHEER
  CHECK
  THANKS
  LOOK
}

type DailyReportReaction {
  staffId: String!
  type: DailyReportReactionType!
  createdAt: String!
}

type DailyReportComment {
  id: ID!
  staffId: String!
  authorName: String
  body: String!
  createdAt: String!
}

type DailyReport @model @auth(rules: [{ allow: private }]) {
  id: ID!
  staffId: String!
    @index(
      name: "dailyReportsByStaffId"
      sortKeyFields: ["reportDate"]
      queryField: "dailyReportsByStaffId"
    )
  reportDate: String!
  title: String!
  content: String
  status: DailyReportStatus!
  updatedAt: String
  reactions: [DailyReportReaction]
  comments: [DailyReportComment]
  version: Int
}

# 共同編集用のバッチ更新型
input ShiftRequestBatchUpdateInput {
  id: ID!
  staffId: String!
  targetMonth: String!
  entries: [ShiftRequestDayPreferenceInput]
  expectedVersion: Int # 楽観的ロック用
  updatedBy: String!
}

input ShiftRequestDayPreferenceInput {
  date: String!
  status: ShiftRequestStatus!
  isLocked: Boolean
}

type ShiftRequestBatchUpdateResult {
  success: Boolean!
  updatedRequests: [ShiftRequest]
  errors: [ShiftRequestBatchError]
}

type ShiftRequestBatchError {
  id: ID!
  message: String!
  code: String
}
`;

export const data = defineData({
  migratedAmplifyGen1DynamoDbTableMappings: migratedTableMappings.length > 0
    ? migratedTableMappings
    : undefined,
  authorizationModes: isProduction
    ? { defaultAuthorizationMode: 'userPool' }
    : {
      defaultAuthorizationMode: 'apiKey',
      apiKeyAuthorizationMode: { expiresInDays: 365 },
    },
  schema,
});

export function applyEscapeHatches(backend: Backend) {
  const enableImportedTablePitr = getDeploymentProfile(branchName).backup?.enableImportedTablePitr;
  const cfnGraphqlApi = backend.data.resources.cfnResources.cfnGraphqlApi;
  cfnGraphqlApi.additionalAuthenticationProviders = isProduction ? [] : [
    {
      authenticationType: 'AMAZON_COGNITO_USER_POOLS',
      userPoolConfig: {
        userPoolId: backend.auth.resources.userPool.userPoolId,
        awsRegion: backend.auth.stack.region,
      },
    },
  ];
  const importedTableResources = backend.data.stack.node.findAll()
    .filter((resource): resource is CfnResource =>
      CfnResource.isCfnResource(resource) &&
      resource.cfnResourceType === 'Custom::ImportedAmplifyDynamoDBTable')
    .sort((left, right) => left.node.path.localeCompare(right.node.path));

  for (const [index, resource] of importedTableResources.entries()) {
    resource.addOverride('DeletionPolicy', 'Retain');
    resource.addOverride('UpdateReplacePolicy', 'Retain');
    if (index > 0) {
      // DynamoDB limits TagResource calls to five per second per account.
      resource.addResourceDependency(importedTableResources[index - 1]);
    }
    if (enableImportedTablePitr) {
      // The table manager disables live PITR when the custom resource omits it.
      resource.addPropertyOverride('pointInTimeRecoverySpecification', {
        pointInTimeRecoveryEnabled: true,
      });
    }
  }
}
