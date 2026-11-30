import { describe, expect, it } from "vitest";
import { numberPlaceholders } from "./sql";

describe("postgres placeholders", () => {
  it("numbers question marks in order", () => {
    expect(numberPlaceholders("SELECT * FROM calls WHERE workflow_id = ? AND step = ? LIMIT ?")).toBe(
      "SELECT * FROM calls WHERE workflow_id = $1 AND step = $2 LIMIT $3",
    );
  });
});
