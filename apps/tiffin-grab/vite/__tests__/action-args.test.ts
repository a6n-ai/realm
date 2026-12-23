import { describe, expect, it } from "vitest";
import { packActionArgs, unpackActionArgs } from "../action-args";

describe("action arguments", () => {
  it.each([[[]], [["a"]], [["order", { n: 1, list: [1, 2] }, null]]])("keeps plain arguments %j as they are", (args) => {
    expect(unpackActionArgs(packActionArgs(args))).toEqual(args);
  });

  it("sends a lone FormData as FormData, repeated fields and files included", async () => {
    const form = new FormData();
    form.append("tag", "a");
    form.append("tag", "b");
    form.append("file", new File(["hi"], "p.txt"));
    const wire = packActionArgs([form]);
    expect(wire).toBeInstanceOf(FormData);
    const [back] = unpackActionArgs(wire) as [FormData];
    expect(back.getAll("tag")).toEqual(["a", "b"]);
    expect(await (back.get("file") as File).text()).toBe("hi");
    expect([...back.keys()]).toEqual(["tag", "tag", "file"]);
  });

  it("keeps the other arguments, and their order, beside a FormData", () => {
    const form = new FormData();
    form.append("body", "hello");
    const [ticket, back] = unpackActionArgs(packActionArgs(["tkt_1", form])) as [string, FormData];
    expect(ticket).toBe("tkt_1");
    expect(back.get("body")).toBe("hello");
  });

  it("refuses two FormData arguments, which one body cannot carry", () => {
    expect(() => packActionArgs([new FormData(), new FormData()])).toThrow(/FormData/);
  });

  it.each([null, "x", { a: 1 }])("refuses a body that is not a packed argument list (%j)", (raw) => {
    expect(() => unpackActionArgs(raw)).toThrow(/arguments/);
  });

  it("refuses a FormData whose argument list is not valid", () => {
    const form = new FormData();
    form.append("__action_args", "{}");
    expect(() => unpackActionArgs(form)).toThrow(/arguments/);
  });
});
