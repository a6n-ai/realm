import { revalidatePath } from "@/lib/web/cache";

export function revalidateAccount() {
  revalidatePath("/dashboard/account");
  revalidatePath("/me/account");
}
