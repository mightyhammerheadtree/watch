import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Home } from "./Home";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onNavigate = vi.fn();

beforeEach(async () => {
  onNavigate.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Home onNavigate={onNavigate} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const input = () => host.querySelector<HTMLInputElement>("input")!;
const form = () => host.querySelector<HTMLFormElement>("form")!;

// React tracks the value itself, so set it through the native setter.
async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => act(async () => {
  form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
});
const slash = (target: EventTarget = document.body, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

it("submits the trimmed input and clears the field", async () => {
  await type("  example.com  ");
  await submit();
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith("example.com");
  expect(input().value).toBe("");
});

it("does nothing on an empty or blank submit", async () => {
  await submit();
  await type("   ");
  await submit();
  expect(onNavigate).not.toHaveBeenCalled();
});

it("hands a shortcut's url to onNavigate", async () => {
  const link = host.querySelector<HTMLAnchorElement>(".home-shortcut")!;
  await act(async () => link.click());
  expect(onNavigate).toHaveBeenCalledWith("https://play.geforcenow.com/");
});

it("focuses the search on /, but not while typing or with a modifier", async () => {
  expect(document.activeElement).not.toBe(input());
  const press = slash();
  expect(press.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(input());

  input().blur();
  const other = document.createElement("textarea");
  document.body.append(other);
  other.focus();
  expect(slash(other).defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(other);

  const editable = document.createElement("div");
  editable.contentEditable = "true";
  document.body.append(editable);
  Object.defineProperty(editable, "isContentEditable", { value: true });
  expect(slash(editable).defaultPrevented).toBe(false);

  expect(slash(document.body, { ctrlKey: true }).defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(other);
  other.remove();
  editable.remove();
});
