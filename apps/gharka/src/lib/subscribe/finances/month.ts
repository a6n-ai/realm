const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Dubai" });
export const monthOf = (at: number) => month.format(at);
