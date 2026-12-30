import { sql } from "drizzle-orm";
import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { childrenDef } from "./children";
import { usersDef } from "./auth";
import type { ClassPricing, PriceTable } from "@/lib/pricing/types";
import type { RepeatPattern } from "@/lib/sessions/pattern";
import type { BookingPricing } from "./discounts";

export const SESSION_CATEGORIES = [
  "kids",
  "adults",
  "birthday",
  "school",
  "drop_in",
  "private",
  "other",
] as const;
export type SessionCategory = (typeof SESSION_CATEGORIES)[number];
export const ATTENDANCE_MODES = ["stay", "drop_off", "either"] as const;
export type AttendanceMode = (typeof ATTENDANCE_MODES)[number];
export const BOOKING_STATUSES = ["pending", "confirmed", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const CLASS_BOOKING_TYPES = ["bookable", "enquire_only"] as const;
export type ClassBookingType = (typeof CLASS_BOOKING_TYPES)[number];
export const OCCURRENCE_STATUSES = ["scheduled", "cancelled"] as const;
export type OccurrenceStatus = (typeof OCCURRENCE_STATUSES)[number];
export const classBookingType = { enumValues: [...CLASS_BOOKING_TYPES] } as const;
export const occurrenceStatus = { enumValues: [...OCCURRENCE_STATUSES] } as const;
export const sessionCategory = { enumValues: [...SESSION_CATEGORIES] } as const;
export const sessionAttendance = { enumValues: [...ATTENDANCE_MODES] } as const;
export const bookingStatus = { enumValues: [...BOOKING_STATUSES] } as const;
/** Bookable offering. Table is studio_sessions so it does not collide with Better Auth `session`. */
/** One dated session of a class. Times and capacity are copied from the class pattern and may be edited per day. */

export const bookingChildrenDef = defineTable(
  "booking_children",
  {
    id: c.id("bkc"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    bookingId: c.ref("booking_id").notNull().references(() => bookingsDef.columns.id),
    childId: c.ref("child_id").notNull().references(() => childrenDef.columns.id),
    waiverUsed: c.bool("waiver_used").notNull().default(false),
  },
  (d) => [
    unique("booking_children_booking_child_idx").on(d.bookingId, d.childId),
  ],
);

export const bookingsDef = defineTable(
  "bookings",
  {
    id: c.id("bkg"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    sessionId: c.ref("session_id").notNull().references(() => studioSessionsDef.columns.id),
    occurrenceId: c.ref("occurrence_id").notNull().references(() => studioSessionOccurrencesDef.columns.id),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    seats: c.int("seats").notNull().default(1),
    startsAt: c.timestamp("starts_at").notNull(),
    endsAt: c.timestamp("ends_at").notNull(),
    optionKey: c.text("option_key"),
    lengthMinutes: c.int("length_minutes").notNull(),
    extensionSteps: c.int("extension_steps").notNull().default(0),
    adults: c.int("adults").notNull().default(0),
    status: c.string("status", 64).$type<"pending" | "confirmed" | "cancelled">().notNull().default("confirmed"),
    pricing: c.json<BookingPricing>("pricing"),
  },
  (d) => [
    check("bookings_status_enum", (t) => oneOf(t.status, ["pending","confirmed","cancelled"])),
    index("bookings_session_status_idx").on(d.sessionId, d.status),
    index("bookings_occurrence_status_idx").on(d.occurrenceId, d.status),
    index("bookings_user_idx").on(d.userId),
    unique("bookings_occurrence_user_open_idx").on(d.occurrenceId, d.userId).where((t) => sql`${t.status} IN ('confirmed', 'pending')`),
  ],
);

export const studioSessionOccurrencesDef = defineTable(
  "studio_session_occurrences",
  {
    version: c.int("version").notNull().default(0),
    id: c.id("occ"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    sessionId: c.ref("session_id").notNull().references(() => studioSessionsDef.columns.id),
    occursOn: c.string("occurs_on", 10).notNull(),
    startsAt: c.timestamp("starts_at").notNull(),
    endsAt: c.timestamp("ends_at").notNull(),
    capacity: c.int("capacity").notNull(),
    prices: c.json<PriceTable>("prices"),
    status: c.string("status", 64).$type<"scheduled" | "cancelled">().notNull().default("scheduled"),
    edited: c.bool("edited").notNull().default(false),
  },
  (d) => [
    check("studio_session_occurrences_status_enum", (t) => oneOf(t.status, ["scheduled","cancelled"])),
    unique("studio_session_occurrences_session_day_idx").on(d.sessionId, d.occursOn),
    index("studio_session_occurrences_starts_idx").on(d.startsAt),
  ],
);

export const studioSessionsDef = defineTable(
  "studio_sessions",
  {
    version: c.int("version").notNull().default(0),
    id: c.id("stn"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    title: c.text("title").notNull(),
    category: c.string("category", 64).$type<"kids" | "adults" | "birthday" | "school" | "drop_in" | "private" | "other">().notNull(),
    capacity: c.int("capacity").notNull(),
    location: c.text("location"),
    attendanceMode: c.string("attendance_mode", 64).$type<"stay" | "drop_off" | "either">().notNull().default("either"),
    published: c.bool("published").notNull().default(false),
    archived: c.bool("archived").notNull().default(false),
    photos: c.json<string[]>("photos").notNull().$defaultFn(() => []),
    summary: c.text("summary").notNull().default(""),
    included: c.text("included"),
    scheduleLine: c.text("schedule_line"),
    groupSize: c.text("group_size"),
    ageMin: c.int("age_min"),
    ageMax: c.int("age_max"),
    ageWaiver: c.bool("age_waiver").notNull().default(false),
    bookingType: c.string("booking_type", 64).$type<"bookable" | "enquire_only">().notNull().default("bookable"),
    color: c.text("color").notNull().default("pink"),
    pricing: c.json<ClassPricing>("pricing").notNull(),
    prices: c.json<PriceTable>("prices"),
    pattern: c.json<RepeatPattern>("pattern"),
    sortOrder: c.int("sort_order").notNull().default(0),
  },
  (d) => [
    check("studio_sessions_category_enum", (t) => oneOf(t.category, ["kids","adults","birthday","school","drop_in","private","other"])),
    check("studio_sessions_attendance_mode_enum", (t) => oneOf(t.attendanceMode, ["stay","drop_off","either"])),
    check("studio_sessions_booking_type_enum", (t) => oneOf(t.bookingType, ["bookable","enquire_only"])),
    index("studio_sessions_published_sort_idx").on(d.published, d.sortOrder),
  ],
);
