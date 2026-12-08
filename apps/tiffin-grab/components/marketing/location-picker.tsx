"use client";

import { LocationPicker as SharedLocationPicker } from "@foundry/design-system";
import { detectFranchiseByIp, listLocationsAction } from "@/lib/tenant/detect-location";

export function LocationPicker() {
  return <SharedLocationPicker fetchLocations={listLocationsAction} detectSuggestion={detectFranchiseByIp} />;
}
