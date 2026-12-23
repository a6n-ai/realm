import { buildPlanContext, toCalendarInputs, type PlanView, dropOffCategory } from "@/lib/deliveries/view/adapter";
import { buildTrips, type Trip } from "@/lib/deliveries/view";
import { defaultWeek, parseWeekParam, splitAgenda, weekStartOn, type Agenda } from "@/lib/deliveries/view/week";


export type OrderWeek = {
  plan: PlanView;
  trips: Trip[];
  agenda: Agenda;
  weekStart: string;
  firstWeek: string;
  lastWeek: string;
  now: number;
};
