/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as _lib_actor from "../_lib/actor.js";
import type * as agentActions from "../agentActions.js";
import type * as agentCost from "../agentCost.js";
import type * as agentCostHelpers from "../agentCostHelpers.js";
import type * as agentEscalationHelpers from "../agentEscalationHelpers.js";
import type * as agentEscalations from "../agentEscalations.js";
import type * as agentPrompts from "../agentPrompts.js";
import type * as agentTools from "../agentTools.js";
import type * as agentWorkers from "../agentWorkers.js";
import type * as aiWorkforce from "../aiWorkforce.js";
import type * as appeals from "../appeals.js";
import type * as appointmentManagement from "../appointmentManagement.js";
import type * as appointments from "../appointments.js";
import type * as ar from "../ar.js";
import type * as auth from "../auth.js";
import type * as authorizationBot from "../authorizationBot.js";
import type * as authorizations from "../authorizations.js";
import type * as availability from "../availability.js";
import type * as billing from "../billing.js";
import type * as billingBot from "../billingBot.js";
import type * as billingReports from "../billingReports.js";
import type * as bookings from "../bookings.js";
import type * as claimTransactions from "../claimTransactions.js";
import type * as claims from "../claims.js";
import type * as clara from "../clara.js";
import type * as clearinghouseTransactions from "../clearinghouseTransactions.js";
import type * as compliance from "../compliance.js";
import type * as consents from "../consents.js";
import type * as credentialing from "../credentialing.js";
import type * as crisis from "../crisis.js";
import type * as crisisClassifier from "../crisisClassifier.js";
import type * as crons from "../crons.js";
import type * as demoRequests from "../demoRequests.js";
import type * as denialReplay from "../denialReplay.js";
import type * as denials from "../denials.js";
import type * as devSeed from "../devSeed.js";
import type * as diagnoses from "../diagnoses.js";
import type * as dina from "../dina.js";
import type * as eligibility from "../eligibility.js";
import type * as era from "../era.js";
import type * as feeSchedule from "../feeSchedule.js";
import type * as feedback from "../feedback.js";
import type * as files from "../files.js";
import type * as handoff from "../handoff.js";
import type * as handoffInternal from "../handoffInternal.js";
import type * as handoffInternalMutations from "../handoffInternalMutations.js";
import type * as handoffInternalQueries from "../handoffInternalQueries.js";
import type * as hello from "../hello.js";
import type * as homework from "../homework.js";
import type * as homeworkInternal from "../homeworkInternal.js";
import type * as insurance from "../insurance.js";
import type * as intake from "../intake.js";
import type * as launchReadiness from "../launchReadiness.js";
import type * as mandatoryReports from "../mandatoryReports.js";
import type * as marketingBot from "../marketingBot.js";
import type * as matching from "../matching.js";
import type * as maya from "../maya.js";
import type * as mayaInternal from "../mayaInternal.js";
import type * as memory from "../memory.js";
import type * as noShowPredictions from "../noShowPredictions.js";
import type * as nora from "../nora.js";
import type * as notes from "../notes.js";
import type * as outcomesBot from "../outcomesBot.js";
import type * as patientAccess from "../patientAccess.js";
import type * as patientAppointments from "../patientAppointments.js";
import type * as patientBilling from "../patientBilling.js";
import type * as patientChart from "../patientChart.js";
import type * as patientHome from "../patientHome.js";
import type * as patientTimeline from "../patientTimeline.js";
import type * as patients from "../patients.js";
import type * as policies from "../policies.js";
import type * as recordings from "../recordings.js";
import type * as recurring from "../recurring.js";
import type * as reengagement from "../reengagement.js";
import type * as reminders from "../reminders.js";
import type * as replayLab from "../replayLab.js";
import type * as reports from "../reports.js";
import type * as screenings from "../screenings.js";
import type * as scribe from "../scribe.js";
import type * as secureMessages from "../secureMessages.js";
import type * as series from "../series.js";
import type * as sessionTools from "../sessionTools.js";
import type * as settings from "../settings.js";
import type * as slidingScale from "../slidingScale.js";
import type * as staffAppointments from "../staffAppointments.js";
import type * as staffSchedule from "../staffSchedule.js";
import type * as structuredNotes from "../structuredNotes.js";
import type * as superbills from "../superbills.js";
import type * as supervision from "../supervision.js";
import type * as therapistPatients from "../therapistPatients.js";
import type * as therapists from "../therapists.js";
import type * as transcripts from "../transcripts.js";
import type * as treatmentPlans from "../treatmentPlans.js";
import type * as vendorMatrix from "../vendorMatrix.js";
import type * as video from "../video.js";
import type * as videoRooms from "../videoRooms.js";
import type * as waitlist from "../waitlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "_lib/actor": typeof _lib_actor;
  agentActions: typeof agentActions;
  agentCost: typeof agentCost;
  agentCostHelpers: typeof agentCostHelpers;
  agentEscalationHelpers: typeof agentEscalationHelpers;
  agentEscalations: typeof agentEscalations;
  agentPrompts: typeof agentPrompts;
  agentTools: typeof agentTools;
  agentWorkers: typeof agentWorkers;
  aiWorkforce: typeof aiWorkforce;
  appeals: typeof appeals;
  appointmentManagement: typeof appointmentManagement;
  appointments: typeof appointments;
  ar: typeof ar;
  auth: typeof auth;
  authorizationBot: typeof authorizationBot;
  authorizations: typeof authorizations;
  availability: typeof availability;
  billing: typeof billing;
  billingBot: typeof billingBot;
  billingReports: typeof billingReports;
  bookings: typeof bookings;
  claimTransactions: typeof claimTransactions;
  claims: typeof claims;
  clara: typeof clara;
  clearinghouseTransactions: typeof clearinghouseTransactions;
  compliance: typeof compliance;
  consents: typeof consents;
  credentialing: typeof credentialing;
  crisis: typeof crisis;
  crisisClassifier: typeof crisisClassifier;
  crons: typeof crons;
  demoRequests: typeof demoRequests;
  denialReplay: typeof denialReplay;
  denials: typeof denials;
  devSeed: typeof devSeed;
  diagnoses: typeof diagnoses;
  dina: typeof dina;
  eligibility: typeof eligibility;
  era: typeof era;
  feeSchedule: typeof feeSchedule;
  feedback: typeof feedback;
  files: typeof files;
  handoff: typeof handoff;
  handoffInternal: typeof handoffInternal;
  handoffInternalMutations: typeof handoffInternalMutations;
  handoffInternalQueries: typeof handoffInternalQueries;
  hello: typeof hello;
  homework: typeof homework;
  homeworkInternal: typeof homeworkInternal;
  insurance: typeof insurance;
  intake: typeof intake;
  launchReadiness: typeof launchReadiness;
  mandatoryReports: typeof mandatoryReports;
  marketingBot: typeof marketingBot;
  matching: typeof matching;
  maya: typeof maya;
  mayaInternal: typeof mayaInternal;
  memory: typeof memory;
  noShowPredictions: typeof noShowPredictions;
  nora: typeof nora;
  notes: typeof notes;
  outcomesBot: typeof outcomesBot;
  patientAccess: typeof patientAccess;
  patientAppointments: typeof patientAppointments;
  patientBilling: typeof patientBilling;
  patientChart: typeof patientChart;
  patientHome: typeof patientHome;
  patientTimeline: typeof patientTimeline;
  patients: typeof patients;
  policies: typeof policies;
  recordings: typeof recordings;
  recurring: typeof recurring;
  reengagement: typeof reengagement;
  reminders: typeof reminders;
  replayLab: typeof replayLab;
  reports: typeof reports;
  screenings: typeof screenings;
  scribe: typeof scribe;
  secureMessages: typeof secureMessages;
  series: typeof series;
  sessionTools: typeof sessionTools;
  settings: typeof settings;
  slidingScale: typeof slidingScale;
  staffAppointments: typeof staffAppointments;
  staffSchedule: typeof staffSchedule;
  structuredNotes: typeof structuredNotes;
  superbills: typeof superbills;
  supervision: typeof supervision;
  therapistPatients: typeof therapistPatients;
  therapists: typeof therapists;
  transcripts: typeof transcripts;
  treatmentPlans: typeof treatmentPlans;
  vendorMatrix: typeof vendorMatrix;
  video: typeof video;
  videoRooms: typeof videoRooms;
  waitlist: typeof waitlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
