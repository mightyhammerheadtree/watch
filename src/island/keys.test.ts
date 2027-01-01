import { nextFocusIndex, nextGridIndex } from "./keys";

it("moves down and up, clamped at the ends", () => {
  expect(nextFocusIndex(3, 0, "ArrowDown")).toBe(1);
  expect(nextFocusIndex(3, 2, "ArrowDown")).toBe(2);
  expect(nextFocusIndex(3, 1, "ArrowUp")).toBe(0);
  expect(nextFocusIndex(3, 0, "ArrowUp")).toBe(0);
});

it("enters the list from outside at the near end", () => {
  expect(nextFocusIndex(3, -1, "ArrowDown")).toBe(0);
  expect(nextFocusIndex(3, -1, "ArrowUp")).toBe(2);
});

it("ignores other keys and empty lists", () => {
  expect(nextFocusIndex(3, 0, "ArrowRight")).toBeNull();
  expect(nextFocusIndex(0, -1, "ArrowDown")).toBeNull();
});

describe("along the island", () => {
  it("moves right and left, clamped, and jumps with Home and End", () => {
    expect(nextFocusIndex(5, 0, "ArrowRight", "horizontal")).toBe(1);
    expect(nextFocusIndex(5, 4, "ArrowRight", "horizontal")).toBe(4);
    expect(nextFocusIndex(5, 0, "ArrowLeft", "horizontal")).toBe(0);
    expect(nextFocusIndex(5, 2, "Home", "horizontal")).toBe(0);
    expect(nextFocusIndex(5, 2, "End", "horizontal")).toBe(4);
    expect(nextFocusIndex(5, 2, "ArrowDown", "horizontal")).toBeNull();
  });
});

describe("in the games grid", () => {
  it("moves by one across and by a row up and down", () => {
    expect(nextGridIndex(14, 0, "ArrowRight", 6)).toBe(1);
    expect(nextGridIndex(14, 0, "ArrowLeft", 6)).toBe(0);
    expect(nextGridIndex(14, 1, "ArrowDown", 6)).toBe(7);
    expect(nextGridIndex(14, 7, "ArrowUp", 6)).toBe(1);
  });

  it("leaves upwards from the first row", () => {
    expect(nextGridIndex(14, 3, "ArrowUp", 6)).toBe("above");
  });

  it("drops into a shorter last row at its end, and stays put on the last row", () => {
    expect(nextGridIndex(14, 10, "ArrowDown", 6)).toBe(13);
    expect(nextGridIndex(14, 13, "ArrowDown", 6)).toBe(13);
    expect(nextGridIndex(14, 12, "ArrowDown", 6)).toBe(12);
  });

  it("ignores other keys, empty grids and no current cell", () => {
    expect(nextGridIndex(14, 0, "Enter", 6)).toBeNull();
    expect(nextGridIndex(0, 0, "ArrowDown", 6)).toBeNull();
    expect(nextGridIndex(14, -1, "ArrowDown", 6)).toBeNull();
  });
});
