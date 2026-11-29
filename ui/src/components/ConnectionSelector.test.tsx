import React from "react";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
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
  const services = within(screen.getByRole("navigation", { name: "Redis services" }));

  expect(environments.getByRole("link", { name: "dev" })).toHaveAttribute("aria-current", "true");
  expect(services.getByRole("link", { name: "shared" })).toHaveAttribute("aria-current", "true");
  expect(services.queryByRole("link", { name: "prod-first" })).toBeNull();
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
