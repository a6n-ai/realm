import DriversError from "@/app/(dashboard)/dashboard/dispatch/drivers/error";
import { segmentFailed } from "./segment-failed";

/** The drivers tab's error.tsx. */
export const DriversFailed = segmentFailed(DriversError);
