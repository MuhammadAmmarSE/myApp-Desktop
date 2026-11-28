import { describe, expect, it } from "vitest";
import { initials, ordinal, readingTime } from "@/lib/format";
import { describe as describeAction, remember, savedWord } from "@/lib/capture";

describe("format", () => {
  it("ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
  });
  it("initials", () => {
    expect(initials("Alex Morgan")).toBe("AM");
    expect(initials("jamie")).toBe("J");
    expect(initials("  ")).toBe("?");
    expect(initials("Mary Ann Lee")).toBe("MA");
  });
  it("reading time", () => {
    expect(readingTime("")).toEqual({ words: 0, minutes: 1 });
    expect(readingTime("word ".repeat(660)).minutes).toBe(3);
  });
});

describe("capture cards", () => {
  it("describes each kind of thing the AI found", () => {
    expect(describeAction({ type: "item", name: "Milk", qty: "2", list: "grocery", mode: "store", today: true }, "PKR")).toEqual({ title: "Milk (2)", edit: "name", detail: "Grocery · buy today" });
    expect(describeAction({ type: "money", money_type: "expense", amount: 1200, category: "Fuel", note: "Fuel", date: "2026-11-26" } as never, "PKR").detail).toMatch(/^Spent .*1,200 · Fuel · /);
    expect(describeAction({ type: "clip", text: "ABC-123", tags: [] } as never, "PKR")).toEqual({ title: "ABC-123", edit: "text", detail: "Saved text" });
  });
  it("a change or a delete of something you have says what changes, and can't be reworded", () => {
    const was = { kind: "money" as const, data: { type: "expense", amount: 1500, category: "Bills", note: "Claude top-up", date: "2026-11-26", currency: "PKR" } };
    const get = (id: string) => (id === "m1" ? was : null);
    const change = describeAction({ type: "change", id: "m1", kind: "money", set: { amount: 2000 }, title: "Claude top-up" }, "PKR", undefined, undefined, undefined, undefined, get);
    expect(change).toEqual({ title: "Claude top-up", edit: "", area: "Change · Money", detail: "Amount Rs 1,500 → Rs 2,000" });
    const remove = describeAction({ type: "remove", id: "m1", kind: "money", title: "Claude top-up" }, "PKR", undefined, undefined, undefined, undefined, get);
    expect(remove.area).toBe("Delete · Money");
    expect(remove.edit).toBe("");
    expect(remove.detail).toMatch(/^Will be deleted · /);
  });
  it("says what was saved, and what couldn't be", () => {
    expect(savedWord(1)).toBe("Saved");
    expect(savedWord(3)).toBe("Saved 3 things");
    expect(savedWord(2, 1)).toBe("Saved 2 things. One was not here any more");
    expect(savedWord(0, 1)).toBe("Not saved: it isn't here any more");
    expect(savedWord(0, 2)).toBe("Not saved: those aren't here any more");
  });
  it("remembers what you typed, newest first, without repeats", () => {
    expect(remember(["b", "a"], "a")).toEqual(["a", "b"]);
    expect(remember(["1", "2", "3"], "4", 3)).toEqual(["4", "1", "2"]);
  });
});
