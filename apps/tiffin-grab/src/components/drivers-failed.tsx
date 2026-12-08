import DriversError from "@/app/(dashboard)/dashboard/dispatch/drivers/error";
import { segmentFailed } from "./segment-failed";

export const DriversFailed = segmentFailed(DriversError);
