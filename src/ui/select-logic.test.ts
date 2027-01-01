import { nextIndex } from "./select-logic";

// Ported from assets/js/b.dropdown.test.js. The argument order is now
// (current, count, key).
describe("nextIndex", () => {
  it("steps through options with the arrow keys", () => {
    expect(nextIndex(0, 4, "ArrowDown")).toBe(1);
    expect(nextIndex(2, 4, "ArrowUp")).toBe(1);
  });

  it("stops at either end instead of wrapping", () => {
    expect(nextIndex(3, 4, "ArrowDown")).toBe(3);
    expect(nextIndex(0, 4, "ArrowUp")).toBe(0);
  });

  it("jumps to the ends with Home and End", () => {
    expect(nextIndex(2, 4, "Home")).toBe(0);
    expect(nextIndex(1, 4, "End")).toBe(3);
  });

  it("starts from the first option when nothing is highlighted", () => {
    expect(nextIndex(-1, 4, "ArrowDown")).toBe(0);
    expect(nextIndex(-1, 4, "ArrowUp")).toBe(0);
  });

  it("leaves the index alone for other keys or an empty list", () => {
    expect(nextIndex(2, 4, "a")).toBe(2);
    expect(nextIndex(0, 0, "ArrowDown")).toBe(-1);
  });
});
