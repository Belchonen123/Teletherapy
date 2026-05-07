/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as appointments from "../appointments.js";
import type * as auth from "../auth.js";
import type * as consents from "../consents.js";
import type * as demoRequests from "../demoRequests.js";
import type * as files from "../files.js";
import type * as hello from "../hello.js";
import type * as insurance from "../insurance.js";
import type * as intake from "../intake.js";
import type * as notes from "../notes.js";
import type * as patientAccess from "../patientAccess.js";
import type * as patients from "../patients.js";
import type * as screenings from "../screenings.js";
import type * as settings from "../settings.js";
import type * as therapistPatients from "../therapistPatients.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  appointments: typeof appointments;
  auth: typeof auth;
  consents: typeof consents;
  demoRequests: typeof demoRequests;
  files: typeof files;
  hello: typeof hello;
  insurance: typeof insurance;
  intake: typeof intake;
  notes: typeof notes;
  patientAccess: typeof patientAccess;
  patients: typeof patients;
  screenings: typeof screenings;
  settings: typeof settings;
  therapistPatients: typeof therapistPatients;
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
