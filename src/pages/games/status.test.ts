import { gamesStatus } from "./status";

it("words the status line for each state", () => {
  expect(gamesStatus("loading", "games", 0, "")).toBe("loading games…");
  expect(gamesStatus("loading", "webports", 0, "")).toBe("loading webports…");
  expect(gamesStatus("error", "webports", 0, "")).toBe("couldn’t load webports.");
  expect(gamesStatus("ready", "games", 12, "bowl")).toBeNull();
  expect(gamesStatus("ready", "games", 0, " tetris ")).toBe("no games match “tetris”.");
  expect(gamesStatus("ready", "webports", 0, "")).toBe("no webports yet.");
});
