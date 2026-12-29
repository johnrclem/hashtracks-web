import { databaseHostLabel } from "./local-database";

describe("databaseHostLabel", () => {
  it.each([
    ["postgresql://me:secret@db.example.com:18763/app", "db.example.com:18763"],
    ["postgresql://me@localhost/app?sslmode=disable", "localhost"],
    ["postgresql://me@localhost/app?host=db.example.com", "(unclear from the URL)"],
    ["not a url", "(unclear from the URL)"],
    ["", "(unclear from the URL)"],
  ])("%s → %s", (url, label) => {
    expect(databaseHostLabel(url)).toBe(label);
  });
});
