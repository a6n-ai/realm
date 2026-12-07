import { createErrorText } from "@foundry/console/error-text";

export const { errorText, reasonText } = createErrorText({
  forbidden: "You do not have access to do that.",
  unauthorized: "Your session ended. Sign in again.",
  invalid: "Check the details and try again.",
  password_exists: "This account already has a password. Change it from Account.",
  bad_origin: "That request was blocked. Reload the page and try again.",
  no_organization: "You are not in any organisation yet.",
});
