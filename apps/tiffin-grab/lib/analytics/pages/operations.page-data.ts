import { getDeliveriesDaily, getDeliveryStatusMix, getOperationsStats, getRouteLoadByDriver } from "@/lib/analytics/operations.service";
import { operationsWith } from "./operations-core";

export const {
  operationsSources,
  operationsLayout,
  operationsStats,
  operationsSkips,
  operationsCalendar,
  operationsStatuses,
  operationsDrivers,
} = operationsWith({
  getDeliveriesDaily,
  getDeliveryStatusMix,
  getOperationsStats,
  getRouteLoadByDriver,
});
