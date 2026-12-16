import { getEmployeeRollup } from "@/lib/analytics/employees.service";
import { getMoneyFormatter } from "@/lib/settings";
import { employeesWith } from "./employees-core";

export const {
  employeesSources,
  employeesStats,
  employeesCards,
  employeesRevenue,
  employeesWorkload,
  employeesLeads,
  employeesTickets,
  employeesTable,
} = employeesWith({
  getEmployeeRollup,
  getMoneyFormatter,
});
