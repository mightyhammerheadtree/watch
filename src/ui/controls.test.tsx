import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { Segmented } from "./Segmented";
import { Switch } from "./Switch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const useOf = (el: Element | null) => el?.querySelector("use")?.getAttribute("href")?.split("#")[1];

it("draws the switch's check inside the knob, hidden from assistive tech", async () => {
  await act(async () => root.render(<Switch label="Glass" checked onChange={() => {}} />));
  const knob = host.querySelector('[role="switch"] .switch-knob')!;
  expect(knob.getAttribute("aria-hidden")).toBe("true");
  expect(useOf(knob.querySelector(".switch-check"))).toBe("check");
  // The name is still only the label.
  expect(host.querySelector('[role="switch"]')!.getAttribute("aria-label")).toBe("Glass");
  expect(host.querySelector('[role="switch"]')!.textContent).toBe("");
});

it("gives every segmented option a leading check (shown on the selected one by CSS)", async () => {
  const options = [{ value: "a", label: "All" }, { value: "b", label: "Movies" }];
  await act(async () => root.render(<Segmented label="Type" value="b" options={options} onChange={() => {}} />));
  const radios = [...host.querySelectorAll('[role="radio"]')];
  expect(radios.map((radio) => radio.textContent)).toEqual(["All", "Movies"]);
  for (const radio of radios) {
    expect(radio.classList.contains("sl")).toBe(true);
    expect(useOf(radio.querySelector(".seg-label > .seg-check"))).toBe("check");
  }
  expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
});

it("puts buttons on the state layer and the press squish", async () => {
  await act(async () =>
    root.render(
      <>
        <Button>go</Button>
        <IconButton icon="x" label="Close" />
      </>,
    ),
  );
  for (const button of host.querySelectorAll("button")) {
    expect(button.classList.contains("sl")).toBe(true);
    expect(button.classList.contains("squish")).toBe(true);
  }
});
