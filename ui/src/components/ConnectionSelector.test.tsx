import React from "react";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import ConnectionSelector from "./ConnectionSelector";

test("retains an available service and uses the destination's first service otherwise", () => {
  window.ROOT_PATH = "";
  const connections = [
    { environment: "dev", name: "dev-only", addr: "127.0.0.1:16381" },
    { environment: "dev", name: "shared", addr: "127.0.0.1:16379" },
    { environment: "prod", name: "prod-first", addr: "127.0.0.1:16382" },
    { environment: "prod", name: "shared", addr: "127.0.0.1:16380" },
  ];
  const { rerender } = render(
    <ConnectionSelector connections={connections} selected={connections[1]} />,
    { wrapper: ({ children }) => <MemoryRouter>{children}</MemoryRouter> }
  );
  const environments = within(screen.getByRole("navigation", { name: "Redis environments" }));

  expect(environments.getByRole("link", { name: "dev" })).toHaveAttribute("aria-current", "true");
  expect(screen.getByLabelText("Service", { selector: "input" })).toHaveValue("shared");
  expect(environments.getByRole("link", { name: "prod" })).toHaveAttribute(
    "href",
    "/environments/~prod/services/~shared/"
  );

  rerender(<ConnectionSelector connections={connections} selected={connections[0]} />);
  expect(environments.getByRole("link", { name: "prod" })).toHaveAttribute(
    "href",
    "/environments/~prod/services/~prod-first/"
  );
});

test("searches only the active environment and highlights a match with the keyboard", () => {
  window.ROOT_PATH = "";
  const dev = Array.from({ length: 10 }, (_, i) => ({
    environment: "dev",
    name: i === 9 ? "Nébula / 🚀" : `orbit-dev-${i}`,
    addr: "127.0.0.1:16379",
  }));
  const prod = Array.from({ length: 10 }, (_, i) => ({
    environment: "prod",
    name: `orbit-prod-${i}`,
    addr: "127.0.0.1:16380",
  }));
  render(
    <ConnectionSelector connections={[...dev, ...prod]} selected={dev[0]} />,
    { wrapper: ({ children }) => <MemoryRouter>{children}</MemoryRouter> }
  );

  const input = screen.getByLabelText("Service", { selector: "input" });
  fireEvent.focus(input);
  const listbox = within(screen.getByRole("listbox"));
  expect(listbox.getAllByRole("option")).toHaveLength(10);
  expect(listbox.queryByRole("option", { name: "orbit-prod-9" })).toBeNull();

  fireEvent.change(input, { target: { value: "Nebula" } });
  const option = listbox.getByRole("option", { name: "Nébula / 🚀" });
  expect(listbox.getAllByRole("option")).toEqual([option]);

  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input).toHaveAttribute("aria-activedescendant", option.id);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.blur(input);
  expect(input).toHaveValue("orbit-dev-0");
});
