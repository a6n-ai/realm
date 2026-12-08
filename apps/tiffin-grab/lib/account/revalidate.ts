import { revalidatePath } from "next/cache";

export function revalidateAccount() {
  revalidatePath("/dashboard/account");
  revalidatePath("/me/account");
}
